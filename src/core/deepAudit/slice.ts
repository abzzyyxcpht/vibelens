import type { ArchitectureGraph, DeepAuditSlice, Finding, ParsedFile, SourceFile } from '../types';
import { LAYER_ORDER } from '../types';
import { fnv1a } from '../utils/hash';

const MAX_SLICE_CHARS = 16000;
const MAX_NODES = 32;
const MAX_RISK_FINDINGS = 10;

function estimateChars(value: DeepAuditSlice): number {
  return JSON.stringify({ ...value, charCount: 0, estimatedTokens: 0 }).length;
}

/** AST 预切片：只给深诊模型四层拓扑、规则位置与计数，不携带源码、原始标识符或字面量。 */
export function buildDeepAuditSlice(
  files: SourceFile[],
  parsedFiles: ParsedFile[],
  graph: ArchitectureGraph,
  findings: Finding[],
  projectLabel: string,
): DeepAuditSlice {
  const findingByFile = new Set(findings.map((f) => f.file));
  const entries = new Set(graph.entryPaths);
  const nodePriority = (node: ArchitectureGraph['nodes'][number]): number => {
    if (entries.has(node.path)) return 0;
    if (findingByFile.has(node.path)) return 1;
    return 2 + Math.min(10, node.fanIn);
  };

  const nodes = graph.nodes
    .filter((node) => node.kind === 'file')
    .sort((a, b) => nodePriority(a) - nodePriority(b) || a.path.localeCompare(b.path))
    .slice(0, MAX_NODES)
    .map((node) => {
      return {
        path: node.path,
        layer: node.layer,
        loc: node.loc,
        reason: `入度 ${node.fanIn}，出度 ${node.fanOut}`,
        exports: [],
        packages: [],
      };
    });

  // 只发送已知调用类型和位置，方法名、参数与字面量留在浏览器内。
  const externalCalls = parsedFiles
    .flatMap((file) =>
      file.calls.flatMap((call) => {
        const kind = /^(?:window\.)?(fetch|postMessage)$|^(axios|supabase)\./.exec(call.callee);
        return kind ? [{ path: file.path, line: call.line, callee: kind[1] ?? kind[2] }] : [];
      }),
    )
    .sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line)
    .slice(0, 30);

  const findingCounts = new Map<
    string,
    { severity: Finding['severity']; category: Finding['category']; ruleId: string; count: number }
  >();
  for (const finding of findings) {
    const key = `${finding.severity}:${finding.category}:${finding.ruleId}`;
    const current = findingCounts.get(key);
    if (current) current.count += 1;
    else
      findingCounts.set(key, {
        severity: finding.severity,
        category: finding.category,
        ruleId: finding.ruleId,
        count: 1,
      });
  }

  const riskFindings = findings.slice(0, MAX_RISK_FINDINGS).map((finding) => ({
    file: finding.file,
    line: finding.line,
    ruleId: finding.ruleId,
    severity: finding.severity,
    title: `${finding.ruleId} · ${finding.category}`,
    detail: `静态规则定位至第 ${finding.line} 行`,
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
      layers: Object.fromEntries(
        LAYER_ORDER.map((layer) => [layer, graph.layerStats[layer].files]),
      ) as DeepAuditSlice['project']['layers'],
      cycles: graph.cycleComponentCount,
      cycleFiles: graph.cycleFileCount,
      findings: ['blocker', 'warning', 'missing'].flatMap((severity) =>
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
    entries: [],
    snippets: [],
    externalCalls,
    riskFindings,
    fingerprint: `slice-${fnv1a(fingerprintParts.join('|'))}`,
    sourceChars,
    charCount: 0,
    estimatedTokens: 0,
  };

  // 优先保留风险定位，在预算内收敛元数据数量。
  let measured = estimateChars(slice);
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
