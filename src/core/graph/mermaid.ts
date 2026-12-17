import {
  LAYER_LABEL,
  LAYER_ORDER,
  type ArchitectureEdge,
  type ArchitectureGraph,
  type ArchitectureNode,
  type Finding,
  type LayerId,
  type Severity,
} from '../types';
import { buildFocusSubgraph } from './subgraph';

export interface MermaidGraphOptions {
  maxNodes?: number;
  includePackages?: boolean;
}

export interface MermaidGraphResult {
  code: string;
  nodeCount: number;
  edgeCount: number;
  totalFileCount: number;
  totalEdgeCount: number;
  trimmed: boolean;
}

const DEFAULT_MAX_NODES = 42;
const MAX_EDGES = 120;

const SEVERITY_RANK: Record<Severity, number> = {
  blocker: 0,
  warning: 1,
  missing: 2,
};

function escapeMermaidLabel(value: string): string {
  return value
    .replace(/\r?\n/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function recordWorstSeverity(map: Map<string, Severity>, nodeId: string, severity: Severity): void {
  const current = map.get(nodeId);
  if (!current || SEVERITY_RANK[severity] < SEVERITY_RANK[current]) {
    map.set(nodeId, severity);
  }
}

/**
 * 将架构依赖图渲染为确定性 Mermaid flowchart LR 文本。
 * 纯函数，无随机性；超出节点上限时自动采用核心风险子图裁剪。
 */
export function renderMermaidGraph(
  graph: ArchitectureGraph,
  findings: Finding[],
  options: MermaidGraphOptions = {},
): MermaidGraphResult {
  const maxNodes = Math.max(1, options.maxNodes ?? DEFAULT_MAX_NODES);
  const includePackages = options.includePackages ?? false;

  const allFileNodes = graph.nodes.filter((node) => node.kind === 'file');
  let trimmed = false;
  let candidateNodes: ArchitectureNode[];
  let candidateEdges: ArchitectureEdge[];

  if (allFileNodes.length > maxNodes) {
    trimmed = true;
    const focus = buildFocusSubgraph(graph, findings, { maxFiles: maxNodes });
    const focusFiles = focus.nodes.filter((node) => node.kind === 'file');
    if (focusFiles.length > 0) {
      candidateNodes = focus.nodes;
      candidateEdges = focus.edges;
    } else {
      const fallbackFiles = [...allFileNodes]
        .sort((a, b) => a.path.localeCompare(b.path) || a.id.localeCompare(b.id))
        .slice(0, maxNodes);
      const fallbackIds = new Set(fallbackFiles.map((node) => node.id));
      candidateNodes = includePackages
        ? graph.nodes.filter((node) => fallbackIds.has(node.id) || node.kind === 'package')
        : fallbackFiles;
      const allowed = new Set(candidateNodes.map((node) => node.id));
      candidateEdges = graph.edges.filter((edge) => allowed.has(edge.from) && allowed.has(edge.to));
    }
  } else {
    candidateNodes = graph.nodes;
    candidateEdges = graph.edges;
  }

  const keptNodes = candidateNodes.filter((node) => includePackages || node.kind === 'file');
  const sortedNodes = [...keptNodes].sort(
    (a, b) =>
      a.path.localeCompare(b.path) ||
      (a.kind === b.kind ? 0 : a.kind === 'file' ? -1 : 1) ||
      a.id.localeCompare(b.id),
  );

  const mermaidIdByNodeId = new Map<string, string>();
  sortedNodes.forEach((node, index) => {
    mermaidIdByNodeId.set(node.id, `n${index}`);
  });

  const cycleGroup = new Map<string, number>();
  graph.cycles.forEach((group, groupIndex) => {
    for (const path of group) cycleGroup.set(`file:${path}`, groupIndex);
  });

  const worstByNodeId = new Map<string, Severity>();
  for (const finding of findings) {
    recordWorstSeverity(worstByNodeId, `file:${finding.file}`, finding.severity);
    if (finding.scope.kind === 'package' && finding.scope.packageName) {
      recordWorstSeverity(worstByNodeId, `pkg:${finding.scope.packageName}`, finding.severity);
    }
  }

  const nodesByLayer: Record<LayerId, ArchitectureNode[]> = {
    ui: [],
    logic: [],
    data: [],
    external: [],
  };
  for (const node of sortedNodes) {
    nodesByLayer[node.layer].push(node);
  }

  const lines: string[] = ['flowchart LR'];

  for (const layer of LAYER_ORDER) {
    lines.push(`  subgraph ${layer}["${escapeMermaidLabel(LAYER_LABEL[layer])}"]`);
    for (const node of nodesByLayer[layer]) {
      const mermaidId = mermaidIdByNodeId.get(node.id)!;
      const label = node.kind === 'package' ? `pkg: ${node.path}` : node.path;
      const severity = worstByNodeId.get(node.id);
      const classSuffix =
        severity === 'blocker' ? ':::blocker' : severity === 'warning' ? ':::warning' : '';
      lines.push(`    ${mermaidId}["${escapeMermaidLabel(label)}"]${classSuffix}`);
    }
    lines.push('  end');
  }

  const edgeDedup = new Map<string, { from: string; to: string }>();
  for (const edge of candidateEdges) {
    if (!includePackages && edge.kind === 'package') continue;
    if (edge.from === edge.to) continue;
    if (!mermaidIdByNodeId.has(edge.from) || !mermaidIdByNodeId.has(edge.to)) continue;
    const key = `${edge.from}\u0000${edge.to}`;
    if (!edgeDedup.has(key)) {
      edgeDedup.set(key, { from: edge.from, to: edge.to });
    }
  }

  const sortedEdges = [...edgeDedup.values()].sort(
    (a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to),
  );
  if (sortedEdges.length > MAX_EDGES) {
    trimmed = true;
  }
  const cappedEdges = sortedEdges.slice(0, MAX_EDGES);

  for (const edge of cappedEdges) {
    const fromId = mermaidIdByNodeId.get(edge.from)!;
    const toId = mermaidIdByNodeId.get(edge.to)!;
    const fromCycle = cycleGroup.get(edge.from);
    const toCycle = cycleGroup.get(edge.to);
    const isCycle = fromCycle !== undefined && fromCycle === toCycle;
    const connector = isCycle ? '-. 循环 .->' : '-->';
    lines.push(`  ${fromId} ${connector} ${toId}`);
  }

  lines.push('  classDef blocker fill:#fbeae7,stroke:#b42318,stroke-width:2px,color:#7a160f');
  lines.push('  classDef warning fill:#fbf0dd,stroke:#9a5608,stroke-width:1.5px,color:#6b3b05');

  if (trimmed) {
    const keptFileCount = sortedNodes.filter((node) => node.kind === 'file').length;
    const comment = `%% 已裁剪：展示 ${keptFileCount} / ${allFileNodes.length} 个文件节点、${cappedEdges.length} / ${sortedEdges.length} 条依赖边，仅代表核心风险子图，非完整架构`;
    lines.splice(1, 0, comment);
  }

  return {
    code: lines.join('\n'),
    nodeCount: sortedNodes.length,
    edgeCount: cappedEdges.length,
    totalFileCount: allFileNodes.length,
    totalEdgeCount: sortedEdges.length,
    trimmed,
  };
}
