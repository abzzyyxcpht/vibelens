import type {
  ArchitectureGraph,
  DeepAuditSlice,
  Finding,
  ParsedFile,
  SourceFile,
} from '../types';
import { LAYER_ORDER } from '../types';
import { fnv1a } from '../utils/hash';
import { maskSecret } from '../audit/helpers';

const MAX_SLICE_CHARS = 16000;
const MAX_NODES = 32;
const MAX_ENTRIES = 2;
const MAX_SNIPPETS = 6;
const MAX_RISK_FINDINGS = 10;
const SNIPPET_RADIUS = 9;
const SNIPPET_CHARS = 900;

const KEYWORDS = [
  'auth',
  'permission',
  'role',
  'session',
  'token',
  'guard',
  'admin',
  'price',
  'pricing',
  'checkout',
  'payment',
  'order',
  'submit',
  'upload',
  'onClick',
  'useEffect',
  'fetch(',
  'localStorage',
];

function redact(content: string, findings: Finding[]): string {
  let value = content;
  for (const finding of findings) {
    if (finding.category !== 'secret') continue;
    const literal = finding.scope.literal;
    if (!literal || literal.length < 8) continue;
    value = value.split(literal).join(maskSecret(literal));
  }
  return value;
}

function windowFor(
  file: SourceFile,
  parsed: ParsedFile | null,
  findings: Finding[],
): { start: number; end: number; reason: string } | null {
  const lines = file.content.split(/\r?\n/);
  const hits: number[] = [];
  const reasons = new Set<string>();
  for (const finding of findings) {
    if (finding.file !== file.path) continue;
    hits.push(finding.line);
    reasons.add(finding.ruleId);
  }
  lines.forEach((line, index) => {
    if (KEYWORDS.some((keyword) => line.toLowerCase().includes(keyword.toLowerCase()))) {
      hits.push(index + 1);
    }
  });
  if (parsed) {
    for (const call of parsed.calls) {
      if (/fetch|axios|supabase|postMessage/.test(call.callee)) hits.push(call.line);
    }
    for (const sink of parsed.domSinks) hits.push(sink.line);
  }
  if (hits.length === 0) return null;
  const sorted = [...new Set(hits)].sort((a, b) => a - b);
  const center = sorted[Math.floor(sorted.length / 2)];
  const start = Math.max(1, center - SNIPPET_RADIUS);
  const end = Math.min(lines.length, center + SNIPPET_RADIUS);
  return {
    start,
    end,
    reason: reasons.size > 0 ? `命中 ${[...reasons].slice(0, 3).join(' / ')}` : '状态 / 权限 / 外部调用片段',
  };
}

function capContent(content: string, limit: number): string {
  return content.length <= limit ? content : `${content.slice(0, limit)}\n…（已截断）`;
}

function estimateChars(value: DeepAuditSlice): number {
  return JSON.stringify({ ...value, charCount: 0, estimatedTokens: 0 }).length;
}

/** AST 预切片：只给深诊模型四层拓扑、入口、风险片段，绝不发送完整源码。 */
export function buildDeepAuditSlice(
  files: SourceFile[],
  parsedFiles: ParsedFile[],
  graph: ArchitectureGraph,
  findings: Finding[],
  projectLabel: string,
): DeepAuditSlice {
  const parsedByPath = new Map(parsedFiles.map((parsed) => [parsed.path, parsed]));
  const fileByPath = new Map(files.map((file) => [file.path, file]));
  const findingByFile = new Map<string, Finding[]>();
  for (const finding of findings) {
    const list = findingByFile.get(finding.file) ?? [];
    list.push(finding);
    findingByFile.set(finding.file, list);
  }

  const nodePriority = (path: string): number => {
    if (graph.entryPaths.includes(path)) return 0;
    if (findingByFile.has(path)) return 1;
    const node = graph.nodes.find((item) => item.kind === 'file' && item.path === path);
    return 2 + Math.min(10, node?.fanIn ?? 0);
  };

  const nodes = graph.nodes
    .filter((node) => node.kind === 'file')
    .sort((a, b) => nodePriority(a.path) - nodePriority(b.path) || a.path.localeCompare(b.path))
    .slice(0, MAX_NODES)
    .map((node) => {
      const parsed = parsedByPath.get(node.path);
      return {
        path: node.path,
        layer: node.layer,
        loc: node.loc,
        reason: node.layerReason,
        exports: (parsed?.exports ?? []).map((item) => item.name).slice(0, 8),
        packages: [
          ...new Set(
            (parsed?.imports ?? [])
              .map((item) => item.specifier)
              .filter((specifier) => !specifier.startsWith('.'))
              .map((specifier) => specifier.split('/').slice(0, 2).join('/')),
          ),
        ].slice(0, 8),
      };
    });

  const entries = graph.entryPaths
    .map((path) => fileByPath.get(path))
    .filter((file): file is SourceFile => Boolean(file))
    .slice(0, MAX_ENTRIES)
    .map((file) => ({
      path: file.path,
      reason: '应用入口 / 路由挂载点',
      content: capContent(redact(file.content, findings), 650),
    }));

  const snippetCandidates = files
    .map((file) => {
      const window = windowFor(file, parsedByPath.get(file.path) ?? null, findings);
      return window ? { file, window } : null;
    })
    .filter((item): item is { file: SourceFile; window: { start: number; end: number; reason: string } } => Boolean(item))
    .sort((a, b) => {
      const findingDelta = (findingByFile.get(b.file.path)?.length ?? 0) - (findingByFile.get(a.file.path)?.length ?? 0);
      return findingDelta || a.file.path.localeCompare(b.file.path);
    })
    .slice(0, MAX_SNIPPETS);

  const snippets = snippetCandidates.map(({ file, window }) => {
    const lines = file.content.split(/\r?\n/);
    const content = redact(lines.slice(window.start - 1, window.end).join('\n'), findings);
    return {
      path: file.path,
      lineStart: window.start,
      lineEnd: window.end,
      reason: window.reason,
      content: capContent(content, SNIPPET_CHARS),
    };
  });

  const externalCalls = parsedFiles
    .flatMap((parsed) =>
      parsed.calls
        .filter((call) => /fetch|axios\.|supabase\.|postMessage/.test(call.callee))
        .map((call) => ({ path: parsed.path, line: call.line, callee: call.callee })),
    )
    .sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line)
    .slice(0, 30);

  const findingCounts = new Map<string, { severity: Finding['severity']; category: Finding['category']; ruleId: string; count: number }>();
  for (const finding of findings) {
    const key = `${finding.severity}:${finding.category}:${finding.ruleId}`;
    const current = findingCounts.get(key);
    if (current) current.count += 1;
    else findingCounts.set(key, { severity: finding.severity, category: finding.category, ruleId: finding.ruleId, count: 1 });
  }

  const riskFindings = findings
    .slice(0, MAX_RISK_FINDINGS)
    .map((finding) => ({
      file: finding.file,
      line: finding.line,
      ruleId: finding.ruleId,
      severity: finding.severity,
      title: finding.title,
      detail: finding.detail.slice(0, 220),
    }));

  const totalLoc = files.reduce((sum, file) => sum + file.content.split('\n').length, 0);
  const sourceChars = files.reduce((sum, file) => sum + file.content.length, 0);
  const fingerprintParts = [
    projectLabel,
    ...files.map((file) => `${file.path}:${fnv1a(file.content)}`).sort(),
    ...findingCounts.keys(),
  ];
  const slice: DeepAuditSlice = {
    project: {
      label: projectLabel,
      fileCount: files.length,
      loc: totalLoc,
      layers: Object.fromEntries(LAYER_ORDER.map((layer) => [layer, graph.layerStats[layer].files])) as DeepAuditSlice['project']['layers'],
      cycles: graph.cycleComponentCount,
      cycleFiles: graph.cycleFileCount,
      findings: ["blocker", "warning", "missing"].flatMap((severity) =>
        [...findingCounts.values()]
          .filter((item) => item.severity === severity)
          .map((item) => ({
            severity: item.severity,
            category: item.category,
            ruleId: item.ruleId,
            count: item.count,
          })),
      ),
    },
    nodes,
    entries,
    snippets,
    externalCalls,
    riskFindings,
    fingerprint: `slice-${fnv1a(fingerprintParts.join('|'))}`,
    sourceChars,
    charCount: 0,
    estimatedTokens: 0,
  };

  // 预留预算：先压缩片段，再压缩节点，保证单次请求在低 Token 范围。
  let measured = estimateChars(slice);
  while (measured > MAX_SLICE_CHARS && slice.snippets.length > 2) {
    slice.snippets.pop();
    measured = estimateChars(slice);
  }
  while (measured > MAX_SLICE_CHARS && slice.nodes.length > 12) {
    slice.nodes.pop();
    measured = estimateChars(slice);
  }
  while (measured > MAX_SLICE_CHARS && slice.riskFindings.length > 4) {
    slice.riskFindings.pop();
    measured = estimateChars(slice);
  }
  slice.charCount = measured;
  slice.estimatedTokens = Math.ceil(measured / 4);
  return slice;
}
