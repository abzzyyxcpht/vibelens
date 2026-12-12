import type { ArchitectureGraph, FileLanguage, Finding, LayerId, Severity, SourceFile } from '../types';

export interface StackSlice {
  id: string;
  label: string;
  files: number;
  loc: number;
  percent: number;
  tone: 'indigo' | 'copper' | 'info' | 'ink' | 'muted';
}

export interface CouplingPoint {
  path: string;
  layer: LayerId;
  fanIn: number;
  fanOut: number;
  loc: number;
  inCycle: boolean;
  worstSeverity: Severity | null;
  riskCount: number;
}

export interface CouplingSummary {
  points: CouplingPoint[];
  maxFanIn: number;
  maxFanOut: number;
  hubFanIn: number;
  hubFanOut: number;
  hubCount: number;
}

const LANGUAGE_GROUP: Record<FileLanguage, { id: string; label: string; tone: StackSlice['tone'] }> = {
  ts: { id: 'ts', label: 'TypeScript', tone: 'indigo' },
  tsx: { id: 'ts', label: 'TypeScript', tone: 'indigo' },
  js: { id: 'js', label: 'JavaScript', tone: 'copper' },
  jsx: { id: 'js', label: 'JavaScript', tone: 'copper' },
  python: { id: 'python', label: 'Python', tone: 'info' },
  go: { id: 'go', label: 'Go', tone: 'ink' },
  vue: { id: 'vue', label: 'Vue', tone: 'info' },
  css: { id: 'style', label: '样式 / 标记', tone: 'muted' },
  html: { id: 'style', label: '样式 / 标记', tone: 'muted' },
  sql: { id: 'data', label: 'SQL / 配置', tone: 'muted' },
  json: { id: 'data', label: 'SQL / 配置', tone: 'muted' },
  markdown: { id: 'data', label: 'SQL / 配置', tone: 'muted' },
  rules: { id: 'data', label: 'SQL / 配置', tone: 'muted' },
  other: { id: 'data', label: 'SQL / 配置', tone: 'muted' },
};

const SEVERITY_RANK: Record<Severity, number> = {
  blocker: 0,
  warning: 1,
  missing: 2,
};

function countLines(content: string): number {
  if (!content) return 0;
  return content.split(/\r?\n/).length;
}

/** 确定性计算项目技术栈构成（按代码行占比降序排列）。 */
export function computeStackComposition(files: SourceFile[]): StackSlice[] {
  const buckets = new Map<string, { id: string; label: string; tone: StackSlice['tone']; files: number; loc: number }>();
  let totalLoc = 0;

  for (const file of files) {
    const group = LANGUAGE_GROUP[file.language] ?? LANGUAGE_GROUP.other;
    const loc = Math.max(1, countLines(file.content));
    totalLoc += loc;
    const existing = buckets.get(group.id);
    if (existing) {
      existing.files += 1;
      existing.loc += loc;
    } else {
      buckets.set(group.id, {
        id: group.id,
        label: group.label,
        tone: group.tone,
        files: 1,
        loc,
      });
    }
  }

  if (totalLoc === 0) return [];

  return [...buckets.values()]
    .sort((a, b) => b.loc - a.loc || b.files - a.files || a.id.localeCompare(b.id))
    .map((bucket) => ({
      ...bucket,
      percent: Math.max(1, Math.round((bucket.loc / totalLoc) * 100)),
    }));
}

/** 计算全仓文件耦合象限数据（扇入 × 扇出 × 代码规模 × 最严重风险）。 */
export function buildCouplingPoints(graph: ArchitectureGraph, findings: Finding[]): CouplingSummary {
  const cycleSet = new Set(graph.cycles.flat());
  const worstByFile = new Map<string, Severity>();
  const riskCountByFile = new Map<string, number>();

  for (const finding of findings) {
    riskCountByFile.set(finding.file, (riskCountByFile.get(finding.file) ?? 0) + 1);
    const current = worstByFile.get(finding.file);
    if (!current || SEVERITY_RANK[finding.severity] < SEVERITY_RANK[current]) {
      worstByFile.set(finding.file, finding.severity);
    }
  }

  const points: CouplingPoint[] = graph.nodes
    .filter((node) => node.kind === 'file')
    .map((node) => ({
      path: node.path,
      layer: node.layer,
      fanIn: node.fanIn,
      fanOut: node.fanOut,
      loc: node.loc,
      inCycle: cycleSet.has(node.path),
      worstSeverity: worstByFile.get(node.path) ?? null,
      riskCount: riskCountByFile.get(node.path) ?? 0,
    }))
    .sort(
      (a, b) =>
        b.fanIn + b.fanOut - (a.fanIn + a.fanOut) ||
        b.riskCount - a.riskCount ||
        a.path.localeCompare(b.path),
    );

  const maxFanIn = Math.max(2, ...points.map((p) => p.fanIn));
  const maxFanOut = Math.max(2, ...points.map((p) => p.fanOut));
  const hubFanIn = Math.max(1, Math.ceil(maxFanIn / 2));
  const hubFanOut = Math.max(1, Math.ceil(maxFanOut / 2));
  const hubCount = points.filter((p) => p.fanIn >= hubFanIn && p.fanOut >= hubFanOut).length;

  return {
    points,
    maxFanIn,
    maxFanOut,
    hubFanIn,
    hubFanOut,
    hubCount,
  };
}
