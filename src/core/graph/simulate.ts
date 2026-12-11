/**
 * 架构推演沙盘 —— 对既有 ArchitectureGraph 做「如果……会怎样」的纯函数推演。
 *
 * 设计约束：
 * - 纯函数：只读入参 graph，不修改任何节点 / 边 / 统计字段（单测用深冻结验证）。
 * - 确定性：所有输出数组先去重再按码点序排序，刻意不用 localeCompare，
 *   避免不同 ICU 版本给出不同顺序。
 * - 只做图结构推演：不触发网络、模型或重新扫描，结果不写回任何真实扫描产物。
 *
 * 边方向（以 buildGraph.ts 为准，不要凭直觉）：
 * graph.edges 的 `from` 是**导入方**，`to` 是**被导入方**；buildGraph 把 fanOut 记在 from、
 * fanIn 记在 to。所以「沿依赖方向」= 沿 from → to 走，进入的是被依赖方（它 import 了谁），
 * 而不是反向去找「谁 import 了它」。riskPropagation 严格按这个真实方向遍历。
 *
 * 术语提醒：blastRadius.ts 把「导入它的文件」称作「直接下游」，与日常直觉相反；
 * 本模块不使用上游 / 下游这对词，统一写成「导入它的文件」与「它导入的文件」，避免歧义。
 */
import type { ArchitectureEdge, ArchitectureGraph, ArchitectureNode, LayerId } from '../types';
import { LAYER_LABEL } from '../types';
import { findCycles } from './cycles';

/** 沙盘可推演的变更类型；remove-edge 的 from / to 既接受节点 id，也接受裸文件路径。 */
export type SimulationChange =
  | { kind: 'remove-node'; path: string }
  | { kind: 'remove-edge'; from: string; to: string }
  | { kind: 'isolate-file'; path: string }
  | { kind: 'move-layer'; path: string; layer: LayerId };

/** 一次推演的结论；simulated 恒为 true，便于 UI 与真实扫描结果做类型级区分。 */
export interface SimulationResult {
  simulated: true;
  change: SimulationChange;
  /** 受影响文件（路径去重排序，remove-node / isolate-file 不含变更文件自身）。 */
  affectedFiles: string[];
  /** 出现断裂 import 语句的文件（路径去重排序）。 */
  brokenImports: string[];
  /** 本次推演移除的边数。 */
  removedEdges: number;
  /** 依赖环分量数的变化：变更后 - 变更前；负数表示环被打破。 */
  cycleDelta: number;
  /** 从变更点沿真实边方向可达的文件，最多 12 个，按路径排序。 */
  riskPropagation: string[];
  /** 人读结论，首条固定为模拟声明。 */
  notes: string[];
}

const SIMULATION_NOTICE = '模拟推演，不影响真实扫描/健康分。';
const EDGE_DIRECTION_NOTE =
  '边方向说明：graph.edges 的 from 是导入方、to 是被导入方（buildGraph 将 fanOut 记在 from、fanIn 记在 to），riskPropagation 沿 from → to 遍历，进入的是被依赖方，而不是反向追溯导入者。';
const RISK_SCOPE_NOTE = 'riskPropagation 基于变更前的原始图计算，表示该变更点原本沿依赖方向可达的文件。';
/** riskPropagation 的返回上限，超出部分按路径序截断。 */
const MAX_RISK_PROPAGATION = 12;

/** 单个变更的推演中间产物：变更后的边过滤条件、保留节点与影响面。 */
interface ChangePlan {
  /** 变更后仍留在图中的文件路径（remove-node 会剔除被删文件）。 */
  remainingPaths: string[];
  /** 判断一条边在变更后是否仍然存在。 */
  isActive: (edge: ArchitectureEdge) => boolean;
  /** riskPropagation 的遍历起点（文件路径，基于原始图）。 */
  starts: string[];
  affectedFiles: string[];
  brokenImports: string[];
  removedEdges: number;
  notes: string[];
}

/** 码点序比较，替代 localeCompare 以保证跨环境确定性。 */
function comparePaths(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** 去重并按码点序排序。 */
function sortUnique(values: Iterable<string>): string[] {
  return [...new Set(values)].sort(comparePaths);
}

/** 节点 id → 文件路径；包节点（pkg:）返回 null。 */
function pathOfNodeId(id: string): string | null {
  return id.startsWith('file:') ? id.slice(5) : null;
}

/** 把「节点 id 或裸路径」统一成文件路径；包节点返回 null。 */
function normalizeFilePath(input: string): string | null {
  if (input.startsWith('pkg:')) return null;
  return input.startsWith('file:') ? input.slice(5) : input;
}

/** 把「节点 id 或裸路径」统一成文件节点 id；包节点返回 null。 */
function normalizeFileId(input: string): string | null {
  if (input.startsWith('pkg:')) return null;
  return input.startsWith('file:') ? input : `file:${input}`;
}

function collectFileNodes(graph: ArchitectureGraph): Map<string, ArchitectureNode> {
  const fileNodes = new Map<string, ArchitectureNode>();
  for (const node of graph.nodes) {
    if (node.kind === 'file') fileNodes.set(node.path, node);
  }
  return fileNodes;
}

/** 永远保留的边，用于「变更前」与 move-layer 两种不需要过滤的场景。 */
function alwaysActive(): boolean {
  return true;
}

/** 构建文件级邻接表：只收录 file → file 的活跃边，方向与 graph.edges 完全一致。 */
function buildFileAdjacency(
  graph: ArchitectureGraph,
  isActive: (edge: ArchitectureEdge) => boolean,
): Map<string, string[]> {
  const adjacency = new Map<string, string[]>();
  for (const edge of graph.edges) {
    if (!isActive(edge)) continue;
    const from = pathOfNodeId(edge.from);
    const to = pathOfNodeId(edge.to);
    if (!from || !to) continue;
    const list = adjacency.get(from);
    if (list) {
      if (!list.includes(to)) list.push(to);
    } else {
      adjacency.set(from, [to]);
    }
  }
  for (const list of adjacency.values()) list.sort(comparePaths);
  return adjacency;
}

/**
 * 真实计算依赖环分量数，口径与 graph.cycleComponentCount 一致：
 * 只统计长度 > 1 的 SCC 与自环，单节点 SCC 不计入 —— 否则删除任何文件都会让计数机械地 -1，失去信息量。
 */
function countCycleComponents(
  graph: ArchitectureGraph,
  filePaths: string[],
  isActive: (edge: ArchitectureEdge) => boolean,
): number {
  const adjacency = buildFileAdjacency(graph, isActive);
  return findCycles([...filePaths], adjacency).length;
}

/** 从若干起点沿 from → to 方向可达的文件集合（排除起点自身），排序后截断。 */
function collectForwardReachable(
  graph: ArchitectureGraph,
  starts: string[],
): { files: string[]; total: number } {
  if (starts.length === 0) return { files: [], total: 0 };
  const adjacency = buildFileAdjacency(graph, alwaysActive);
  const visited = new Set<string>(starts);
  const queue = [...starts];
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    for (const next of adjacency.get(queue[cursor]) ?? []) {
      if (visited.has(next)) continue;
      visited.add(next);
      queue.push(next);
    }
  }
  for (const start of starts) visited.delete(start);
  const reachable = [...visited].sort(comparePaths);
  return { files: reachable.slice(0, MAX_RISK_PROPAGATION), total: reachable.length };
}

/** 统计某图层文件数，可排除一个文件以推演「移动后」的口径。 */
function countLayerFiles(
  fileNodes: Map<string, ArchitectureNode>,
  layer: LayerId,
  excludePath?: string,
): number {
  let count = 0;
  for (const node of fileNodes.values()) {
    if (node.layer !== layer) continue;
    if (excludePath !== undefined && node.path === excludePath) continue;
    count += 1;
  }
  return count;
}

/**
 * 统计全图跨层边数量，口径同 BlastRadius.metrics.crossLayerEdges：只算 file → file 且两端图层已知的边。
 * overridePath / overrideLayer 用于推演「某文件换层后」的跨层边数，无需改动原图。
 */
function countCrossLayerEdges(
  graph: ArchitectureGraph,
  fileNodes: Map<string, ArchitectureNode>,
  overridePath?: string,
  overrideLayer?: LayerId,
): number {
  let count = 0;
  for (const edge of graph.edges) {
    const from = pathOfNodeId(edge.from);
    const to = pathOfNodeId(edge.to);
    if (!from || !to) continue;
    const fromLayer = from === overridePath ? overrideLayer : fileNodes.get(from)?.layer;
    const toLayer = to === overridePath ? overrideLayer : fileNodes.get(to)?.layer;
    if (fromLayer && toLayer && fromLayer !== toLayer) count += 1;
  }
  return count;
}

/** 带正负号的整数文案。 */
function signed(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}

/** 节点不存在、边不存在等「无影响」场景的空结果。 */
function emptyResult(change: SimulationChange, reason: string): SimulationResult {
  return {
    simulated: true,
    change,
    affectedFiles: [],
    brokenImports: [],
    removedEdges: 0,
    cycleDelta: 0,
    riskPropagation: [],
    notes: [SIMULATION_NOTICE, reason],
  };
}

/**
 * remove-node 与 isolate-file 的公共推演：两者都切断目标文件的全部关联边，
 * 区别只在被删文件是否仍作为孤立节点留在图里，以及是否把它自身计入断裂导入。
 */
function planNodeCut(
  graph: ArchitectureGraph,
  allFilePaths: string[],
  targetPath: string,
  mode: 'remove' | 'isolate',
): ChangePlan {
  const targetId = `file:${targetPath}`;
  const touched = graph.edges.filter((edge) => edge.from === targetId || edge.to === targetId);
  const importers: string[] = [];
  const dependencies: string[] = [];
  for (const edge of touched) {
    const from = pathOfNodeId(edge.from);
    const to = pathOfNodeId(edge.to);
    if (edge.to === targetId && from && from !== targetPath) importers.push(from);
    if (edge.from === targetId && to && to !== targetPath) dependencies.push(to);
  }
  const brokenImports =
    mode === 'isolate' ? sortUnique([...importers, targetPath]) : sortUnique(importers);
  const notes =
    mode === 'remove'
      ? [
          `已模拟移除文件节点 ${targetPath}，连带移除 ${touched.length} 条关联边。`,
          `直接导入它的文件 ${importers.length} 个；它直接导入的文件 ${dependencies.length} 个。`,
        ]
      : [
          `已模拟隔离文件 ${targetPath}，切断其全部入边与出边共 ${touched.length} 条；该文件自身的 import 语句同样失效。`,
          `直接导入它的文件 ${importers.length} 个；它直接导入的文件 ${dependencies.length} 个。`,
        ];
  return {
    remainingPaths:
      mode === 'remove' ? allFilePaths.filter((path) => path !== targetPath) : allFilePaths,
    isActive: (edge) => edge.from !== targetId && edge.to !== targetId,
    starts: [targetPath],
    affectedFiles: sortUnique([...importers, ...dependencies]),
    brokenImports,
    removedEdges: touched.length,
    notes,
  };
}

/** remove-edge 的推演：同一对端点可能存在多条不同 kind 的边，一并移除。 */
function planEdgeCut(
  graph: ArchitectureGraph,
  allFilePaths: string[],
  fromInput: string,
  toInput: string,
): ChangePlan {
  const fromId = normalizeFileId(fromInput);
  const toId = normalizeFileId(toInput);
  if (!fromId || !toId) {
    return {
      remainingPaths: allFilePaths,
      isActive: alwaysActive,
      starts: [],
      affectedFiles: [],
      brokenImports: [],
      removedEdges: 0,
      notes: [`remove-edge 的两端必须是文件节点（不支持 pkg: 包节点）：${fromInput} → ${toInput}，本次推演未产生任何影响。`],
    };
  }
  const removed = graph.edges.filter((edge) => edge.from === fromId && edge.to === toId);
  if (removed.length === 0) {
    return {
      remainingPaths: allFilePaths,
      isActive: alwaysActive,
      starts: [],
      affectedFiles: [],
      brokenImports: [],
      removedEdges: 0,
      notes: [`未在图中找到边 ${fromId} → ${toId}，本次推演未产生任何影响。`],
    };
  }
  const fromPath = pathOfNodeId(fromId);
  const toPath = pathOfNodeId(toId);
  const endpoints = [fromPath, toPath].filter((path): path is string => path !== null);
  return {
    remainingPaths: allFilePaths,
    isActive: (edge) => !(edge.from === fromId && edge.to === toId),
    starts: endpoints,
    affectedFiles: endpoints,
    brokenImports: fromPath ? [fromPath] : [],
    removedEdges: removed.length,
    notes: [
      `已模拟断开边 ${fromId} → ${toId}，共移除 ${removed.length} 条边（同一对端点的不同 kind 边会一并移除）。`,
    ],
  };
}

/** move-layer 的推演：不动图结构，只重算分层标注与跨层边。 */
function planLayerMove(
  graph: ArchitectureGraph,
  fileNodes: Map<string, ArchitectureNode>,
  allFilePaths: string[],
  targetPath: string,
  newLayer: LayerId,
): ChangePlan {
  const targetId = `file:${targetPath}`;
  const node = fileNodes.get(targetPath);
  const oldLayer = node ? node.layer : newLayer;
  const neighbors: string[] = [];
  for (const edge of graph.edges) {
    if (edge.from !== targetId && edge.to !== targetId) continue;
    const from = pathOfNodeId(edge.from);
    const to = pathOfNodeId(edge.to);
    if (from && from !== targetPath) neighbors.push(from);
    if (to && to !== targetPath) neighbors.push(to);
  }
  const oldBefore = countLayerFiles(fileNodes, oldLayer);
  const newBefore = countLayerFiles(fileNodes, newLayer);
  const oldAfter = oldLayer === newLayer ? oldBefore : Math.max(0, oldBefore - 1);
  const newAfter = oldLayer === newLayer ? newBefore : newBefore + 1;
  const crossBefore = countCrossLayerEdges(graph, fileNodes);
  const crossAfter = countCrossLayerEdges(graph, fileNodes, targetPath, newLayer);
  const notes = [
    `层级标注推演：${targetPath} 由「${LAYER_LABEL[oldLayer]}」调整到「${LAYER_LABEL[newLayer]}」；这是分层标注口径的变化，不新增或删除任何节点与边。`,
    oldLayer === newLayer
      ? `目标层与当前层相同，${LAYER_LABEL[oldLayer]} 的文件数保持 ${oldBefore} 个。`
      : `图层文件数：${LAYER_LABEL[oldLayer]} ${oldBefore} → ${oldAfter}；${LAYER_LABEL[newLayer]} ${newBefore} → ${newAfter}。`,
    `全图跨层边（仅统计 file → file，口径同 BlastRadius.crossLayerEdges）：${crossBefore} → ${crossAfter}（Δ${signed(crossAfter - crossBefore)}）。`,
  ];
  return {
    remainingPaths: allFilePaths,
    isActive: alwaysActive,
    starts: [targetPath],
    affectedFiles: sortUnique([targetPath, ...neighbors]),
    brokenImports: [],
    removedEdges: 0,
    notes,
  };
}

/**
 * 对架构图执行一次沙盘推演。
 *
 * @param graph 当前真实架构图，只读，不会被修改
 * @param change 要模拟的变更
 * @returns 受影响文件、断裂导入、边与环的变化、风险传播路径；节点 / 边不存在时返回空结果且不抛错
 */
export function simulateChange(graph: ArchitectureGraph, change: SimulationChange): SimulationResult {
  const fileNodes = collectFileNodes(graph);
  const allFilePaths = sortUnique(fileNodes.keys());

  if (change.kind !== 'remove-edge') {
    const targetPath = normalizeFilePath(change.path);
    if (!targetPath || !fileNodes.has(targetPath)) {
      return emptyResult(change, `未在图中找到文件节点：${change.path}，本次推演未产生任何影响。`);
    }
    const plan =
      change.kind === 'move-layer'
        ? planLayerMove(graph, fileNodes, allFilePaths, targetPath, change.layer)
        : planNodeCut(
            graph,
            allFilePaths,
            targetPath,
            change.kind === 'remove-node' ? 'remove' : 'isolate',
          );
    return finalize(graph, change, plan, allFilePaths, change.kind === 'move-layer');
  }

  const plan = planEdgeCut(graph, allFilePaths, change.from, change.to);
  return finalize(graph, change, plan, allFilePaths, false);
}

/** 统一收尾：真实计算环分量变化、风险传播，并拼装 notes。 */
function finalize(
  graph: ArchitectureGraph,
  change: SimulationChange,
  plan: ChangePlan,
  allFilePaths: string[],
  graphUnchanged: boolean,
): SimulationResult {
  const before = countCycleComponents(graph, allFilePaths, alwaysActive);
  const after = graphUnchanged
    ? before
    : countCycleComponents(graph, plan.remainingPaths, plan.isActive);
  const cycleDelta = after - before;
  const risk = collectForwardReachable(graph, plan.starts);
  const cycleNote =
    cycleDelta === 0
      ? `依赖环分量数不变（${before} 个）。`
      : `依赖环分量数 ${before} → ${after}（Δ${signed(cycleDelta)}）。`;
  const truncationNote =
    risk.total > risk.files.length
      ? [`风险传播共可达 ${risk.total} 个文件，按路径排序后仅保留前 ${MAX_RISK_PROPAGATION} 个。`]
      : [];

  return {
    simulated: true,
    change,
    affectedFiles: plan.affectedFiles,
    brokenImports: plan.brokenImports,
    removedEdges: plan.removedEdges,
    cycleDelta,
    riskPropagation: risk.files,
    notes: [
      SIMULATION_NOTICE,
      EDGE_DIRECTION_NOTE,
      RISK_SCOPE_NOTE,
      ...plan.notes,
      cycleNote,
      ...truncationNote,
    ],
  };
}
