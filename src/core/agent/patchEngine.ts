import { buildFixPreview } from '../compiler/fixPreview';
import { aggregateBlastRadius } from '../graph/blastRadius';
import { recommendCycleBreaks } from '../graph/cycleBreak';
import {
  SEVERITY_LABEL,
  type ArchitectureGraph,
  type Finding,
  type SourceFile,
} from '../types';
import { getRepairAgent, type RepairAgentId } from './personas';

export interface RawAgentPatch {
  file: string;
  line: number;
  original: string;
  replacement: string | null;
  title?: string;
  rationale?: string;
  ruleId?: string;
}

export type PatchGuardStatus =
  | 'safe'
  | 'blocked-frozen'
  | 'blocked-scope'
  | 'blocked-unsafe'
  | 'mismatch';

export interface VisualDiffRow {
  kind: 'ctx' | 'del' | 'add';
  lineNumber: number;
  text: string;
}

export interface ValidatedAgentPatch {
  id: string;
  file: string;
  line: number;
  original: string;
  replacement: string | null;
  title: string;
  rationale: string;
  ruleId: string;
  status: PatchGuardStatus;
  guardNote: string;
  diffRows: VisualDiffRow[];
}

export interface PatchValidationContext {
  files: SourceFile[];
  allowedTargets: Set<string>;
  frozenPaths: Set<string>;
}

const UNSAFE_REPLACEMENT_PATTERNS: { pattern: RegExp; reason: string }[] = [
  { pattern: /\beval\s*\(/, reason: '补丁引入了 eval 动态执行' },
  { pattern: /\bnew\s+Function\s*\(/, reason: '补丁引入了 new Function 动态执行' },
  { pattern: /\bdangerouslySetInnerHTML\b/, reason: '补丁引入了 dangerouslySetInnerHTML' },
  { pattern: /\bv-html\s*=/, reason: '补丁引入了 Vue v-html 原始 HTML 注入' },
  { pattern: /\.innerHTML\s*=/, reason: '补丁引入了 innerHTML 原始写入' },
  { pattern: /InsecureSkipVerify\s*:\s*true/, reason: '补丁禁用了 Go TLS 证书校验' },
  { pattern: /\bverify\s*=\s*False\b/, reason: '补丁关闭了 Python TLS 校验' },
  { pattern: /\bshell\s*=\s*True\b/, reason: '补丁开启了 subprocess shell=True' },
  { pattern: /\bpickle\.loads?\s*\(/, reason: '补丁引入了不安全 pickle 反序列化' },
];

function physicalLines(content: string): string[] {
  return content.match(/[^\n]*\n|[^\n]+$/g) ?? [];
}

function stripEol(line: string): string {
  return line.replace(/\r?\n$/, '');
}

/** 允许 ±6 行容错，解决外部模型行号轻微偏移导致补丁无法命中的兼容性问题。 */
function locateMatchingLine(lines: string[], targetLine: number, original: string): number {
  const cleanOriginal = original.replace(/\r?\n$/, '');
  const idx = targetLine - 1;
  if (idx >= 0 && idx < lines.length && stripEol(lines[idx]) === cleanOriginal) {
    return targetLine;
  }
  const trimmedTarget = cleanOriginal.trim();
  for (let delta = 1; delta <= 6; delta += 1) {
    for (const candidate of [idx - delta, idx + delta]) {
      if (candidate >= 0 && candidate < lines.length) {
        const value = stripEol(lines[candidate]);
        if (value === cleanOriginal || (trimmedTarget.length >= 6 && value.trim() === trimmedTarget)) {
          return candidate + 1;
        }
      }
    }
  }
  return -1;
}

function buildVisualDiffRows(
  lines: string[],
  matchedLine: number,
  original: string,
  replacement: string | null,
): VisualDiffRow[] {
  if (matchedLine < 1 || matchedLine > lines.length) {
    const fallback: VisualDiffRow[] = [{ kind: 'del', lineNumber: Math.max(1, matchedLine), text: original }];
    if (replacement !== null) {
      fallback.push({ kind: 'add', lineNumber: Math.max(1, matchedLine), text: replacement });
    }
    return fallback;
  }
  const idx = matchedLine - 1;
  const start = Math.max(0, idx - 2);
  const end = Math.min(lines.length, idx + 3);
  const rows: VisualDiffRow[] = [];
  for (let i = start; i < end; i += 1) {
    const text = stripEol(lines[i]);
    if (i !== idx) {
      rows.push({ kind: 'ctx', lineNumber: i + 1, text });
    } else {
      rows.push({ kind: 'del', lineNumber: i + 1, text });
      if (replacement !== null) {
        rows.push({ kind: 'add', lineNumber: i + 1, text: replacement });
      }
    }
  }
  return rows;
}

/** 护栏越界防火墙：校验手术靶点边界、冻结白名单、精确行匹配与补丁二次安全规则。 */
export function validateAgentPatch(
  raw: RawAgentPatch,
  ctx: PatchValidationContext,
  index: number,
): ValidatedAgentPatch {
  const file = ctx.files.find((item) => item.path === raw.file);
  const lines = file ? physicalLines(file.content) : [];
  const title = raw.title?.trim() || `修补 ${raw.file}:${raw.line}`;
  const rationale = raw.rationale?.trim() || '按当前风险证据执行最小行级修补。';
  const ruleId = raw.ruleId?.trim() || 'AGENT';
  const id = `patch:${index}:${raw.file}:${raw.line}`;

  if (ctx.frozenPaths.has(raw.file)) {
    return {
      id,
      file: raw.file,
      line: raw.line,
      original: raw.original,
      replacement: raw.replacement,
      title,
      rationale,
      ruleId,
      status: 'blocked-frozen',
      guardNote: '护栏拦截：该文件位于冻结白名单，禁止修改。',
      diffRows: buildVisualDiffRows(lines, raw.line, raw.original, raw.replacement),
    };
  }

  if (ctx.allowedTargets.size > 0 && !ctx.allowedTargets.has(raw.file)) {
    return {
      id,
      file: raw.file,
      line: raw.line,
      original: raw.original,
      replacement: raw.replacement,
      title,
      rationale,
      ruleId,
      status: 'blocked-scope',
      guardNote: '护栏拦截：该文件超出当前手术靶点范围。',
      diffRows: buildVisualDiffRows(lines, raw.line, raw.original, raw.replacement),
    };
  }

  if (raw.replacement !== null) {
    for (const check of UNSAFE_REPLACEMENT_PATTERNS) {
      if (check.pattern.test(raw.replacement)) {
        return {
          id,
          file: raw.file,
          line: raw.line,
          original: raw.original,
          replacement: raw.replacement,
          title,
          rationale,
          ruleId,
          status: 'blocked-unsafe',
          guardNote: `二次安全审计拦截：${check.reason}。`,
          diffRows: buildVisualDiffRows(lines, raw.line, raw.original, raw.replacement),
        };
      }
    }
  }

  if (!file) {
    return {
      id,
      file: raw.file,
      line: raw.line,
      original: raw.original,
      replacement: raw.replacement,
      title,
      rationale,
      ruleId,
      status: 'mismatch',
      guardNote: '当前工作区不存在该文件路径。',
      diffRows: buildVisualDiffRows([], raw.line, raw.original, raw.replacement),
    };
  }

  const matchedLine = locateMatchingLine(lines, raw.line, raw.original);
  if (matchedLine === -1) {
    return {
      id,
      file: raw.file,
      line: raw.line,
      original: raw.original,
      replacement: raw.replacement,
      title,
      rationale,
      ruleId,
      status: 'mismatch',
      guardNote: '源码行内容已变化或未匹配，请检查源码后手动调整。',
      diffRows: buildVisualDiffRows(lines, raw.line, raw.original, raw.replacement),
    };
  }

  const actualOriginal = stripEol(lines[matchedLine - 1]);
  if (raw.replacement === actualOriginal) {
    return {
      id,
      file: raw.file,
      line: matchedLine,
      original: actualOriginal,
      replacement: raw.replacement,
      title,
      rationale,
      ruleId,
      status: 'mismatch',
      guardNote: '替换内容与原行完全一致，无需应用。',
      diffRows: buildVisualDiffRows(lines, matchedLine, actualOriginal, raw.replacement),
    };
  }

  return {
    id,
    file: raw.file,
    line: matchedLine,
    original: actualOriginal,
    replacement: raw.replacement,
    title,
    rationale,
    ruleId,
    status: 'safe',
    guardNote: '守界通过 · 位于允许靶点内且通过补丁安全复核',
    diffRows: buildVisualDiffRows(lines, matchedLine, actualOriginal, raw.replacement),
  };
}

/** 从外部 LLM 回复中解析结构化 JSON 补丁块（容错提取 fenced JSON 或裸对象）。 */
export function extractPatchesFromReply(replyText: string): {
  cleanText: string;
  patches: RawAgentPatch[];
} {
  const patches: RawAgentPatch[] = [];
  const fenceRegex = /```(?:json|vibelens-patch)\s*([\s\S]*?)```/gi;
  let cleanText = replyText;

  for (const match of replyText.matchAll(fenceRegex)) {
    const block = match[1]?.trim();
    if (!block) continue;
    try {
      const parsed = JSON.parse(block) as { patches?: unknown } | unknown[];
      const list = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { patches?: unknown }).patches)
          ? (parsed as { patches: unknown[] }).patches
          : [];
      const extracted: RawAgentPatch[] = [];
      for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        const obj = item as Record<string, unknown>;
        if (
          typeof obj.file === 'string' &&
          typeof obj.line === 'number' &&
          typeof obj.original === 'string' &&
          (typeof obj.replacement === 'string' || obj.replacement === null)
        ) {
          extracted.push({
            file: obj.file.trim(),
            line: Math.max(1, Math.round(obj.line)),
            original: obj.original,
            replacement: obj.replacement,
            title: typeof obj.title === 'string' ? obj.title : undefined,
            rationale: typeof obj.rationale === 'string' ? obj.rationale : undefined,
            ruleId: typeof obj.ruleId === 'string' ? obj.ruleId : undefined,
          });
        }
      }
      if (extracted.length > 0) {
        patches.push(...extracted);
        cleanText = cleanText.replace(match[0], '').trim();
      }
    } catch {
      /* 非 JSON 补丁块保留在正文中 */
    }
  }

  return {
    cleanText: cleanText || '已生成以下可视化修补建议，可在核验红绿 Diff 后直接应用并复扫。',
    patches,
  };
}

/** 原子应用通过护栏校验的补丁（严格保留原始 CRLF/LF 换行风格）。 */
export function applyValidatedPatches(
  files: SourceFile[],
  patches: ValidatedAgentPatch[],
): { nextFiles: SourceFile[]; appliedCount: number; touchedPaths: string[] } {
  const safe = patches.filter((item) => item.status === 'safe');
  if (safe.length === 0) {
    return { nextFiles: files, appliedCount: 0, touchedPaths: [] };
  }
  const byFile = new Map<string, ValidatedAgentPatch[]>();
  for (const patch of safe) {
    const list = byFile.get(patch.file) ?? [];
    list.push(patch);
    byFile.set(patch.file, list);
  }

  let appliedCount = 0;
  const touchedPaths: string[] = [];

  const nextFiles = files.map((file) => {
    const list = byFile.get(file.path);
    if (!list || list.length === 0) return file;
    const rows = physicalLines(file.content);
    const usedLines = new Set<number>();
    // 按行号倒序应用，防止删除行导致后续行号偏移
    const ordered = [...list].sort((a, b) => b.line - a.line);
    let mutated = false;

    for (const patch of ordered) {
      if (usedLines.has(patch.line)) continue;
      const idx = patch.line - 1;
      if (idx < 0 || idx >= rows.length) continue;
      if (stripEol(rows[idx]) !== patch.original) continue;
      const eol = rows[idx].match(/\r?\n$/)?.[0] ?? '';
      if (patch.replacement === null) {
        rows.splice(idx, 1);
      } else {
        rows[idx] = patch.replacement + eol;
      }
      usedLines.add(patch.line);
      appliedCount += 1;
      mutated = true;
    }

    if (!mutated) return file;
    touchedPaths.push(file.path);
    const content = rows.join('');
    return {
      ...file,
      content,
      bytes: new TextEncoder().encode(content).byteLength,
    };
  });

  touchedPaths.sort();
  return { nextFiles, appliedCount, touchedPaths };
}

export interface AgentPromptBuildInput {
  agentId: RepairAgentId;
  projectLabel: string;
  userPrompt: string;
  selectedFindings: Finding[];
  files: SourceFile[];
  graph: ArchitectureGraph;
  allowedTargets: string[];
  frozenPaths: string[];
}

/** 构造发往任意 OpenAI / Anthropic 模型的手术级系统提示词与上下文。 */
export function buildRepairAgentPrompt(input: AgentPromptBuildInput): {
  system: string;
  contextBlock: string;
} {
  const persona = getRepairAgent(input.agentId);
  const fileByPath = new Map(input.files.map((item) => [item.path, item]));
  const targetFindings = input.selectedFindings.slice(0, 8);
  const cycleBreaks = recommendCycleBreaks(input.graph).slice(0, 3);

  const system = [
    persona.systemDirective,
    '回答保持简洁、工程化、使用中文。',
    '若你能给出确定性单行替换补丁，请在回复末尾附带一个 ```vibelens-patch 代码块，严格使用如下 JSON 格式（不得修改冻结文件）：',
    '```vibelens-patch',
    '{"patches":[{"file":"相对路径","line":行号,"original":"原行精确文本(不含换行)","replacement":"替换后行文本或null表示删除","title":"简短修复标题","rationale":"修复理由","ruleId":"规则ID"}]}',
    '```',
  ].join('\n');

  const lines: string[] = [
    `项目：${input.projectLabel}`,
    `允许修改靶点（${input.allowedTargets.length}）：${input.allowedTargets.join(', ') || '当前风险所在文件'}`,
    `绝对冻结白名单（${input.frozenPaths.length}）：${input.frozenPaths.slice(0, 12).join(', ') || '无'}`,
  ];

  if (targetFindings.length > 0) {
    lines.push('', '当前选中风险证据：');
    for (const f of targetFindings) {
      const file = fileByPath.get(f.file);
      const srcLines = file ? file.content.split(/\r?\n/) : [];
      const from = Math.max(0, f.line - 2);
      const to = Math.min(srcLines.length, f.line + 2);
      const snippet = srcLines
        .slice(from, to)
        .map((row, i) => `${from + i + 1}: ${row}`)
        .join('\n');
      lines.push(
        `- [${SEVERITY_LABEL[f.severity]}] ${f.ruleId} (${f.cwe}) ${f.file}:${f.line} ${f.title} — ${f.suggestion}`,
      );
      if (snippet) lines.push(snippet);
    }
  }

  if (cycleBreaks.length > 0) {
    lines.push('', '已识别优先拆环边：');
    for (const rec of cycleBreaks) {
      lines.push(`- ${rec.fromPath}:${rec.line} -> ${rec.toPath}（${rec.reason}）`);
    }
  }

  return { system, contextBlock: lines.join('\n') };
}

/** 零 Key / 未配置模型时的确定性智能体引擎：基于真实 AST、确定性补丁、拆环与冲击波即时生成回答与可视化补丁。 */
export function runDeterministicRepairAgent(input: {
  agentId: RepairAgentId;
  userPrompt: string;
  selectedFindings: Finding[];
  allFindings: Finding[];
  files: SourceFile[];
  graph: ArchitectureGraph;
  allowedTargets: Set<string>;
  frozenPaths: Set<string>;
}): { text: string; patches: ValidatedAgentPatch[] } {
  const persona = getRepairAgent(input.agentId);
  const scopeFindings =
    input.selectedFindings.length > 0
      ? input.selectedFindings
      : input.allFindings.filter((item) => item.severity === 'blocker').slice(0, 6);
  const scope = aggregateBlastRadius(scopeFindings, input.graph, input.files);
  const allowed =
    input.allowedTargets.size > 0
      ? input.allowedTargets
      : new Set(scope.targets.map((item) => item.path));
  const frozen =
    input.frozenPaths.size > 0
      ? input.frozenPaths
      : new Set(scope.frozen.map((item) => item.path));

  const rawPatches: RawAgentPatch[] = [];
  for (const finding of scopeFindings) {
    const preview = buildFixPreview(finding, input.files);
    if (!preview) continue;
    rawPatches.push({
      file: preview.file,
      line: preview.patch.line,
      original: preview.patch.original,
      replacement: preview.patch.replacement,
      title: preview.title,
      rationale: preview.rationale,
      ruleId: preview.ruleId,
    });
  }

  const validated = rawPatches.map((raw, idx) =>
    validateAgentPatch(raw, { files: input.files, allowedTargets: allowed, frozenPaths: frozen }, idx),
  );
  const safeCount = validated.filter((item) => item.status === 'safe').length;
  const cycleBreaks = recommendCycleBreaks(input.graph);
  const q = input.userPrompt;

  const paragraphs: string[] = [];

  if (/循环|拆环|解耦|依赖|枢纽/.test(q) || input.agentId === 'architect') {
    if (cycleBreaks.length > 0) {
      const top = cycleBreaks[0];
      paragraphs.push(
        `【${persona.name}】在依赖图中共检出 ${input.graph.cycleComponentCount} 组循环依赖。优先拆环边为 \`${top.fromPath}:${top.line} → ${top.toPath}\`（${top.reason}，断开后环分量 ${top.cycleDelta}）。`,
      );
      paragraphs.push(
        '推荐实施顺序：先将共享状态或类型定义下沉为无上游依赖的纯模块，再移除上述逆向导入，避免在循环内联修改引发回灌回归。',
      );
    } else {
      paragraphs.push(
        `【${persona.name}】当前依赖图无循环依赖（SCC = 0），结构分层保持清晰。当前涉及 ${allowed.size} 个允许修改文件与 ${frozen.size} 个冻结文件。`,
      );
    }
  } else if (/冻结|边界|波及|白名单/.test(q)) {
    paragraphs.push(
      `【${persona.name}】按反向 8 层 / 正向 3 层冲击波计算，本次手术严格限定在 ${allowed.size} 个目标文件内，锁定 ${frozen.size} 个关联文件为只读冻结边界。`,
    );
    if (frozen.size > 0) {
      paragraphs.push(
        `冻结文件清单（前 6 项）：${[...frozen].slice(0, 6).join('、')}。复扫阶段将逐文件比对 FNV-1a 内容哈希，确保 0 越界改动。`,
      );
    }
  } else if (/验收|清单|指令|契约/.test(q) || input.agentId === 'verifier') {
    paragraphs.push(
      `【${persona.name}】已对照 ${scopeFindings.length} 条目标风险核对边界：允许修改 ${allowed.size} 个文件，冻结 ${frozen.size} 个文件。`,
    );
    paragraphs.push(
      `验收步骤：1) 应用下方 ${safeCount} 份守界补丁并执行实时复扫；2) 确认冻结文件哈希 0 变化；3) 对需业务判断的人工项，切至「TRAE 契约文档」复制执行指令交由 TRAE SOLO 收尾。`,
    );
  } else {
    const manualCount = Math.max(0, scopeFindings.length - safeCount);
    paragraphs.push(
      `【${persona.name}】已对 ${scopeFindings.length} 条目标风险完成 AST 定位与边界校验：生成 ${safeCount} 份可直接可视化应用的守界最小补丁${manualCount > 0 ? `，另有 ${manualCount} 项涉及业务语义重构建议人工或配置大模型深度改写` : ''}。`,
    );
    if (manualCount > 0) {
      const manual = scopeFindings
        .filter((f) => !validated.some((p) => p.file === f.file && p.ruleId === f.ruleId))
        .slice(0, 3);
      if (manual.length > 0) {
        paragraphs.push(
          '需结合业务语义处理的项目：' +
            manual.map((f) => `${f.ruleId}（${f.file}:${f.line}，${f.suggestion}）`).join('；'),
        );
      }
    }
  }

  return {
    text: paragraphs.join('\n\n'),
    patches: validated,
  };
}
