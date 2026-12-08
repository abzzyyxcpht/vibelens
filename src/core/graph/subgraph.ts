import type { ArchitectureEdge, ArchitectureGraph, ArchitectureNode, Finding, Severity } from '../types';

export interface FocusSubgraph {
  nodes: ArchitectureNode[];
  edges: ArchitectureEdge[];
  nodeIds: Set<string>;
  hiddenFiles: number;
  riskFiles: string[];
  coreFiles: string[];
}

export interface FocusSubgraphOptions {
  maxFiles?: number;
  maxCore?: number;
}

const DEFAULT_MAX_FILES = 48;
const DEFAULT_MAX_CORE = 12;

const SEVERITY_WEIGHT: Record<Severity, number> = { blocker: 100, warning: 10, missing: 1 };

/**
 * 大仓库风险子图：风险文件 + 高耦合核心 + 入口 + 1 跳邻接，稳定裁剪。
 * 纯函数，不修改输入；输出保持 graph 原有节点 / 边顺序。
 */
export function buildFocusSubgraph(
  graph: ArchitectureGraph,
  findings: Finding[],
  options: FocusSubgraphOptions = {},
): FocusSubgraph {
  const maxFiles = options.maxFiles ?? DEFAULT_MAX_FILES;
  const maxCore = options.maxCore ?? DEFAULT_MAX_CORE;
  const fileNodes = graph.nodes.filter((node) => node.kind === 'file');
  const fileById = new Map(fileNodes.map((node) => [node.id, node]));

  const riskWeight = new Map<string, number>();
  const riskyPackages = new Set<string>();
  for (const finding of findings) {
    if (finding.scope.kind === 'package' && finding.scope.packageName) {
      riskyPackages.add(finding.scope.packageName);
      continue;
    }
    const id = `file:${finding.file}`;
    if (!fileById.has(id)) continue;
    riskWeight.set(id, (riskWeight.get(id) ?? 0) + SEVERITY_WEIGHT[finding.severity]);
  }

  const riskIds = [...riskWeight.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([id]) => id);

  const coreIds = [...fileNodes]
    .sort(
      (a, b) =>
        b.fanIn + b.fanOut - (a.fanIn + a.fanOut) || a.path.localeCompare(b.path),
    )
    .filter((node) => node.fanIn + node.fanOut > 0)
    .slice(0, maxCore)
    .map((node) => node.id);

  const entryIds = graph.entryPaths.map((path) => `file:${path}`).filter((id) => fileById.has(id));

  const selected = new Set<string>();
  const priority = new Map<string, number>();
  const add = (id: string, level: number): void => {
    if (!fileById.has(id)) return;
    selected.add(id);
    priority.set(id, Math.max(priority.get(id) ?? 0, level));
  };

  for (const id of riskIds) add(id, 3);
  for (const id of entryIds) add(id, 3);
  for (const id of coreIds) add(id, 2);

  const adjacency = new Map<string, Set<string>>();
  for (const edge of graph.edges) {
    if (!edge.from.startsWith('file:') || !edge.to.startsWith('file:')) continue;
    if (!adjacency.has(edge.from)) adjacency.set(edge.from, new Set());
    if (!adjacency.has(edge.to)) adjacency.set(edge.to, new Set());
    adjacency.get(edge.from)?.add(edge.to);
    adjacency.get(edge.to)?.add(edge.from);
  }

  const seeds = [...selected];
  for (const seed of seeds) {
    for (const neighbor of adjacency.get(seed) ?? []) add(neighbor, 1);
  }

  const existingIds = new Set(graph.nodes.map((node) => node.id));
  const riskPackageIds = [...riskyPackages]
    .map((name) => `pkg:${name}`)
    .filter((id) => existingIds.has(id));

  const kept = [...selected]
    .sort(
      (a, b) =>
        (priority.get(b) ?? 0) - (priority.get(a) ?? 0) ||
        (riskWeight.get(b) ?? 0) - (riskWeight.get(a) ?? 0) ||
        (fileById.get(a)?.path ?? '').localeCompare(fileById.get(b)?.path ?? ''),
    )
    .slice(0, maxFiles);

  const keptSet = new Set(kept);
  const keptPackages = new Set<string>();
  for (const edge of graph.edges) {
    if (!keptSet.has(edge.from)) continue;
    if (edge.to.startsWith('pkg:')) keptPackages.add(edge.to);
  }
  for (const id of riskPackageIds) keptPackages.add(id);

  const nodeIds = new Set<string>([...keptSet, ...keptPackages]);
  const nodes = graph.nodes.filter((node) => nodeIds.has(node.id));
  const edges = graph.edges.filter((edge) => nodeIds.has(edge.from) && nodeIds.has(edge.to));

  const riskFiles = riskIds
    .filter((id) => keptSet.has(id))
    .map((id) => fileById.get(id)?.path ?? '')
    .filter(Boolean);
  const coreFiles = coreIds
    .filter((id) => keptSet.has(id))
    .map((id) => fileById.get(id)?.path ?? '')
    .filter(Boolean);

  return {
    nodes,
    edges,
    nodeIds,
    hiddenFiles: Math.max(0, fileNodes.length - keptSet.size),
    riskFiles,
    coreFiles,
  };
}
