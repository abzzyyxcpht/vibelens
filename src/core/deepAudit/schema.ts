import type {
  DeepAuditFindingNote,
  DeepAuditNodeNote,
  DeepAuditResponse,
  DeepAuditSlice,
  Severity,
} from '../types';

const MAX_SLICE_CHARS = 22000;
const MAX_FINDINGS = 10;
const MAX_NODES = 48;
const VALID_SEVERITIES: Severity[] = ['blocker', 'warning', 'missing'];
const CWE_PATTERN = /^CWE-\d{1,4}$/;

function asString(value: unknown, limit: number): string {
  return typeof value === 'string' ? value.trim().slice(0, limit) : '';
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function removeCommentsAndTrailingCommas(input: string): string {
  let result = '';
  let inString = false;
  let quote = '';
  let inLineComment = false;
  let inBlockComment = false;
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    const next = input[index + 1];
    if (inLineComment) {
      if (char === '\n') {
        inLineComment = false;
        result += char;
      } else {
        result += ' ';
      }
      continue;
    }
    if (inBlockComment) {
      if (char === '*' && next === '/') {
        inBlockComment = false;
        result += '  ';
        index += 1;
      } else {
        result += char === '\n' ? '\n' : ' ';
      }
      continue;
    }
    if (inString) {
      result += char;
      if (char === '\\') {
        result += next ?? '';
        index += 1;
      } else if (char === quote) {
        inString = false;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      inString = true;
      quote = char;
      result += char;
      continue;
    }
    if (char === '/' && next === '/') {
      inLineComment = true;
      result += '  ';
      index += 1;
      continue;
    }
    if (char === '/' && next === '*') {
      inBlockComment = true;
      result += '  ';
      index += 1;
      continue;
    }
    result += char;
  }
  return result.replace(/,(\s*[}\]])/g, '$1');
}

function balanceJson(text: string): string {
  let inString = false;
  let escaped = false;
  const stack: string[] = [];
  for (const char of text) {
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === '{' || char === '[') stack.push(char);
    else if (char === '}' || char === ']') stack.pop();
  }
  let closed = text;
  if (inString) closed += '"';
  while (stack.length > 0) {
    const opener = stack.pop();
    closed = closed.replace(/,\s*$/, '') + (opener === '{' ? '}' : ']');
  }
  return closed;
}

/** 兼容 Markdown 围栏、注释、尾随逗号、智能引号与轻度截断的 JSON 修复链。 */
function extractJson(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw;
  let text = raw.replace(/^\uFEFF/, '').trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  if (fenced) text = fenced[1].trim();
  else {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) text = text.slice(start, end + 1);
  }
  text = text.replace(/[\u201c\u201d]/g, '"').replace(/[\u2018\u2019]/g, "'");
  const candidates = [text, removeCommentsAndTrailingCommas(text)];
  const balanced = balanceJson(candidates[1]);
  candidates.push(balanced, removeCommentsAndTrailingCommas(balanced));
  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate) as unknown;
    } catch {
      /* 继续尝试下一级修复 */
    }
  }
  return null;
}

/** 服务端与前端共用的切片校验，防止代理被灌入整库源码。 */
export function validateDeepAuditSlice(raw: unknown): DeepAuditSlice | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const value = raw as Record<string, unknown>;
  const project = value.project;
  if (typeof project !== 'object' || project === null) return null;
  const nodes = asArray(value.nodes);
  const entries = asArray(value.entries);
  const snippets = asArray(value.snippets);
  const externalCalls = asArray(value.externalCalls);
  const riskFindings = asArray(value.riskFindings);
  if (nodes.length > MAX_NODES || entries.length > 4 || snippets.length > 10 || externalCalls.length > 60) return null;
  if (riskFindings.length > 30) return null;
  if (typeof value.fingerprint !== 'string' || value.fingerprint.length > 80) return null;
  const contentSize =
    entries.reduce<number>((sum, item) => sum + asString((item as Record<string, unknown>)?.content, 2000).length, 0) +
    snippets.reduce<number>((sum, item) => sum + asString((item as Record<string, unknown>)?.content, 2000).length, 0);
  if (contentSize > 18000) return null;
  const serialized = JSON.stringify(value);
  if (serialized.length > MAX_SLICE_CHARS) return null;
  return raw as DeepAuditSlice;
}

/** 严格收敛模型 JSON：未知文件、越界行号、非法 CWE 与超长文本全部丢弃。 */
export function parseDeepAuditResponse(raw: unknown, slice: DeepAuditSlice): DeepAuditResponse | null {
  const parsed = extractJson(raw);
  if (typeof parsed !== 'object' || parsed === null) return null;
  const value = parsed as Record<string, unknown>;

  const locByFile = new Map<string, number>();
  for (const node of slice.nodes) locByFile.set(node.path, node.loc);
  for (const snippet of slice.snippets) {
    const current = locByFile.get(snippet.path) ?? 0;
    locByFile.set(snippet.path, Math.max(current, snippet.lineEnd));
  }
  for (const entry of slice.entries) locByFile.set(entry.path, Math.max(locByFile.get(entry.path) ?? 0, entry.content.split('\n').length));

  const rawNodes = asArray(value.nodes).length > 0 ? asArray(value.nodes) : asArray(value.modules);
  const rawFindings = asArray(value.findings).length > 0 ? asArray(value.findings) : asArray(value.issues);

  const nodes: DeepAuditNodeNote[] = [];
  for (const item of rawNodes.slice(0, 40)) {
    if (typeof item !== 'object' || item === null) continue;
    const record = item as Record<string, unknown>;
    const file = asString(record.file ?? record.path, 240);
    const role = asString(record.role ?? record.responsibility, 180);
    if (!file || !role || !locByFile.has(file)) continue;
    nodes.push({ file, role });
  }

  const findings: DeepAuditFindingNote[] = [];
  const seen = new Set<string>();
  for (const item of rawFindings.slice(0, MAX_FINDINGS)) {
    if (typeof item !== 'object' || item === null) continue;
    const record = item as Record<string, unknown>;
    const file = asString(record.file ?? record.path, 240);
    if (!file || !locByFile.has(file)) continue;
    const rawLine = typeof record.line === 'number' ? Math.round(record.line) : 1;
    const line = Math.min(Math.max(1, rawLine), Math.max(1, locByFile.get(file) ?? 1));
    const title = asString(record.title ?? record.name, 120);
    const explanation = asString(record.explanation ?? record.detail, 600);
    if (!title || !explanation) continue;
    const key = `${file}:${line}:${title}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const severity = VALID_SEVERITIES.includes(record.severity as Severity) ? (record.severity as Severity) : 'warning';
    const cwe = CWE_PATTERN.test(asString(record.cwe, 12)) ? asString(record.cwe, 12) : 'CWE-1059';
    findings.push({
      file,
      line,
      cwe,
      severity,
      title,
      explanation,
      fix: asString(record.fix, 500),
      confidence: record.confidence === 'high' ? 'high' : 'medium',
    });
  }

  const skillMarkdown = asString(value.skillMarkdown ?? value.skill, 14000);
  const explicitSummary = asString(value.summary ?? value.overview, 500);
  const result: DeepAuditResponse = {
    summary: explicitSummary || '语义深诊完成，未发现可通过现有切片确认的逻辑缺陷。',
    nodes,
    findings,
    contractHints: asArray(value.contractHints)
      .map((item) => asString(item, 240))
      .filter(Boolean)
      .slice(0, 8),
    skillMarkdown: skillMarkdown.startsWith('#') ? skillMarkdown : skillMarkdown ? `# 项目语义与视觉 Skill\n\n${skillMarkdown}` : '',
  };
  if (result.nodes.length === 0 && result.findings.length === 0 && !result.skillMarkdown && !explicitSummary) {
    return null;
  }
  return result;
}
