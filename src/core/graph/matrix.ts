import { LAYER_ORDER, type ArchitectureGraph, type Finding, type LayerId, type Severity } from '../types';

export type MatrixRelation = 'forward' | 'same' | 'reverse' | 'cycle';

export interface MatrixNodeRow {
  index: number;
  id: string;
  path: string;
  layer: LayerId;
  fanIn: number;
  fanOut: number;
  loc: number;
  inCycle: boolean;
  worstSeverity: Severity | null;
  riskCount: number;
}

export interface MatrixCell {
  edgeId: string;
  fromIndex: number;
  toIndex: number;
  fromPath: string;
  toPath: string;
  fromLayer: LayerId;
  toLayer: LayerId;
  line: number;
  symbols: string[];
  relation: MatrixRelation;
}

export interface MatrixLayerSpan {
  layer: LayerId;
  start: number;
  count: number;
}

export interface DependencyMatrix {
  rows: MatrixNodeRow[];
  cells: MatrixCell[];
  cellMap: Map<string, MatrixCell>;
  layerSpans: MatrixLayerSpan[];
  totalFiles: number;
  hiddenFiles: number;
  totalFileEdges: number;
  forwardCount: number;
  sameLayerCount: number;
  reverseCount: number;
  cycleEdgeCount: number;
  /** 整仓内部文件边中既非循环又非逆向跨层的比例（0–100）。 */
  layerPurity: number;
  /** 整仓有向图耦合密度（0–100，保留一位小数）。 */
  couplingDensity: number;
}

const LAYER_RANK: Record<LayerId, number> = {
  ui: 0,
  logic: 1,
  data: 2,
  external: 3,
};

const SEVERITY_RANK: Record<Severity, number> = {
  blocker: 0,
  warning: 1,
  missing: 2,
};

function classifyEdge(
  fromLayer: LayerId,
  toLayer: LayerId,
  fromCycle: number | undefined,
  toCycle: number | undefined,
): MatrixRelation {
  if (fromCycle !== undefined && fromCycle === toCycle) return 'cycle';
  const diff = LAYER_RANK[fromLayer] - LAYER_RANK[toLayer];
  if (diff > 0) return 'reverse';
  if (diff === 0) return 'same';
  return 'forward';
}

/**
 * 构建确定性依赖结构矩阵（DSM）：
 * 行表示调用方（from），列表示被依赖方（to）。
 * 上三角为常规正向分层依赖，下三角或循环高亮逆向跨层与耦合环。
 */
export function buildDependencyMatrix(
  graph: ArchitectureGraph,
  findings: Finding[],
  limit = 28,
): DependencyMatrix {
  const fileNodes = graph.nodes.filter((node) => node.kind === 'file');
  const nodeById = new Map(fileNodes.map((node) => [node.id, node]));

  const cycleGroup = new Map<string, number>();
  graph.cycles.forEach((group, groupIndex) => {
    for (const path of group) cycleGroup.set(`file:${path}`, groupIndex);
  });

  const worstByFile = new Map<string, Severity>();
  const riskCountByFile = new Map<string, number>();
  for (const finding of findings) {
    riskCountByFile.set(finding.file, (riskCountByFile.get(finding.file) ?? 0) + 1);
    const current = worstByFile.get(finding.file);
    if (!current || SEVERITY_RANK[finding.severity] < SEVERITY_RANK[current]) {
      worstByFile.set(finding.file, finding.severity);
    }
  }

  // 全仓边统计（不受矩阵展示上限裁剪影响，保持真实度量）
  let totalFileEdges = 0;
  let forwardCount = 0;
  let sameLayerCount = 0;
  let reverseCount = 0;
  let cycleEdgeCount = 0;

  for (const edge of graph.edges) {
    if (edge.kind === 'package') continue;
    const fromNode = nodeById.get(edge.from);
    const toNode = nodeById.get(edge.to);
    if (!fromNode || !toNode) continue;
    totalFileEdges += 1;
    const rel = classifyEdge(
      fromNode.layer,
      toNode.layer,
      cycleGroup.get(edge.from),
      cycleGroup.get(edge.to),
    );
    if (rel === 'cycle') cycleEdgeCount += 1;
    else if (rel === 'reverse') reverseCount += 1;
    else if (rel === 'same') sameLayerCount += 1;
    else forwardCount += 1;
  }

  const cleanEdges = forwardCount + sameLayerCount;
  const layerPurity = totalFileEdges === 0 ? 100 : Math.round((cleanEdges / totalFileEdges) * 100);
  const possibleEdges = fileNodes.length * (fileNodes.length - 1);
  const couplingDensity =
    possibleEdges <= 0 ? 0 : Math.round((totalFileEdges / possibleEdges) * 1000) / 10;

  // 若文件超出展示上限，按「循环成员 → 风险严重度 → 扇入+扇出耦合度 → 路径」确定性选取核心文件
  let selectedNodes = [...fileNodes];
  if (selectedNodes.length > limit) {
    selectedNodes.sort((a, b) => {
      const aCycle = cycleGroup.has(a.id) ? 0 : 1;
      const bCycle = cycleGroup.has(b.id) ? 0 : 1;
      if (aCycle !== bCycle) return aCycle - bCycle;
      const aSev = worstByFile.has(a.path) ? SEVERITY_RANK[worstByFile.get(a.path)!] : 9;
      const bSev = worstByFile.has(b.path) ? SEVERITY_RANK[worstByFile.get(b.path)!] : 9;
      if (aSev !== bSev) return aSev - bSev;
      const aDeg = a.fanIn + a.fanOut;
      const bDeg = b.fanIn + b.fanOut;
      if (aDeg !== bDeg) return bDeg - aDeg;
      return a.path.localeCompare(b.path);
    });
    selectedNodes = selectedNodes.slice(0, limit);
  }

  // 最终矩阵行/列按架构分层排序，层内按循环与扇入降序、路径升序排定
  selectedNodes.sort((a, b) => {
    const layerDiff = LAYER_RANK[a.layer] - LAYER_RANK[b.layer];
    if (layerDiff !== 0) return layerDiff;
    const aCycle = cycleGroup.has(a.id) ? 0 : 1;
    const bCycle = cycleGroup.has(b.id) ? 0 : 1;
    if (aCycle !== bCycle) return aCycle - bCycle;
    if (a.fanIn !== b.fanIn) return b.fanIn - a.fanIn;
    return a.path.localeCompare(b.path);
  });

  const rows: MatrixNodeRow[] = selectedNodes.map((node, index) => ({
    index,
    id: node.id,
    path: node.path,
    layer: node.layer,
    fanIn: node.fanIn,
    fanOut: node.fanOut,
    loc: node.loc,
    inCycle: cycleGroup.has(node.id),
    worstSeverity: worstByFile.get(node.path) ?? null,
    riskCount: riskCountByFile.get(node.path) ?? 0,
  }));

  const indexById = new Map(rows.map((row) => [row.id, row]));
  const cells: MatrixCell[] = [];
  const cellMap = new Map<string, MatrixCell>();

  for (const edge of graph.edges) {
    if (edge.kind === 'package') continue;
    const fromRow = indexById.get(edge.from);
    const toRow = indexById.get(edge.to);
    if (!fromRow || !toRow || fromRow.index === toRow.index) continue;
    const key = `${fromRow.index}:${toRow.index}`;
    if (cellMap.has(key)) continue;
    const relation = classifyEdge(
      fromRow.layer,
      toRow.layer,
      cycleGroup.get(edge.from),
      cycleGroup.get(edge.to),
    );
    const cell: MatrixCell = {
      edgeId: edge.id,
      fromIndex: fromRow.index,
      toIndex: toRow.index,
      fromPath: fromRow.path,
      toPath: toRow.path,
      fromLayer: fromRow.layer,
      toLayer: toRow.layer,
      line: edge.line,
      symbols: [...edge.symbols].sort(),
      relation,
    };
    cells.push(cell);
    cellMap.set(key, cell);
  }

  cells.sort((a, b) => a.fromIndex - b.fromIndex || a.toIndex - b.toIndex);

  const layerSpans: MatrixLayerSpan[] = [];
  for (const layer of LAYER_ORDER) {
    const start = rows.findIndex((row) => row.layer === layer);
    if (start === -1) continue;
    const count = rows.filter((row) => row.layer === layer).length;
    layerSpans.push({ layer, start, count });
  }

  return {
    rows,
    cells,
    cellMap,
    layerSpans,
    totalFiles: fileNodes.length,
    hiddenFiles: Math.max(0, fileNodes.length - rows.length),
    totalFileEdges,
    forwardCount,
    sameLayerCount,
    reverseCount,
    cycleEdgeCount,
    layerPurity,
    couplingDensity,
  };
}
