import type { ArchitectureEdge, ArchitectureGraph, ArchitectureNode, LayerId } from '../types';
import { LAYER_LABEL, LAYER_ORDER } from '../types';
import { simulateChange } from './simulate';

export interface CycleBreakRecommendation {
  /** 该建议所属的强连通分量文件列表（已排序）。 */
  cycleFiles: string[];
  edgeId: string;
  fromPath: string;
  toPath: string;
  line: number;
  symbols: string[];
  /** 断开此边后的环分量变化（负数表示成功打破环）。 */
  cycleDelta: number;
  /** 是否属于逆向跨层依赖（例如数据层反向依赖界面层）。 */
  isLayerInversion: boolean;
  /** 为什么优先建议断开这条边。 */
  reason: string;
  /** 可执行的解耦思路。 */
  action: string;
}

function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function layerRank(layer: LayerId): number {
  return LAYER_ORDER.indexOf(layer);
}

function pathOf(id: string): string {
  return id.startsWith('file:') ? id.slice(5) : id;
}

function buildReason(
  fromNode: ArchitectureNode | undefined,
  toNode: ArchitectureNode | undefined,
  symbols: string[],
  cycleDelta: number,
  isLayerInversion: boolean,
): string {
  const parts: string[] = [];
  if (cycleDelta < 0) parts.push(`断开后直接消除 ${Math.abs(cycleDelta)} 组依赖环`);
  else parts.push('多环交织，断开此边可先收窄耦合面');
  if (isLayerInversion && fromNode && toNode) {
    parts.push(`属于逆向跨层（${LAYER_LABEL[fromNode.layer]} → ${LAYER_LABEL[toNode.layer]}）`);
  }
  if (symbols.length > 0) parts.push(`仅引入 ${symbols.length} 个符号（${symbols.slice(0, 3).join(', ')}）`);
  else parts.push('仅存在模块级引用，改造成本最低');
  return parts.join('；');
}

function buildAction(fromPath: string, toPath: string, symbols: string[], isLayerInversion: boolean): string {
  if (isLayerInversion) {
    return `将 ${fromPath} 对 ${toPath} 的逆向引用改为参数注入、回调或独立类型模块，恢复单向分层。`;
  }
  if (symbols.length > 0 && symbols.length <= 2) {
    return `把 ${toPath} 中被 ${fromPath} 引用的 ${symbols.join(' / ')} 抽到无环共享模块，或通过参数传入。`;
  }
  return `在 ${fromPath} 与 ${toPath} 之间引入单向共享契约模块，打破相互 import。`;
}

/**
 * 为每个强连通分量计算「最小影响拆环边」建议。
 * 纯函数 + 真实图推演验证（simulateChange），结果 100% 确定。
 */
export function recommendCycleBreaks(graph: ArchitectureGraph): CycleBreakRecommendation[] {
  if (graph.cycles.length === 0) return [];
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const recommendations: CycleBreakRecommendation[] = [];

  for (const cycle of graph.cycles) {
    const memberIds = new Set(cycle.map((path) => `file:${path}`));
    const internalEdges = graph.edges.filter(
      (edge) => edge.kind === 'import' && memberIds.has(edge.from) && memberIds.has(edge.to),
    );
    if (internalEdges.length === 0) continue;

    interface ScoredCandidate {
      edge: ArchitectureEdge;
      cycleDelta: number;
      inversionSpan: number;
      symbolCount: number;
      affectedCount: number;
      fromPath: string;
      toPath: string;
    }

    const scored: ScoredCandidate[] = internalEdges.map((edge) => {
      const simulation = simulateChange(graph, { kind: 'remove-edge', from: edge.from, to: edge.to });
      const fromNode = nodeById.get(edge.from);
      const toNode = nodeById.get(edge.to);
      const inversionSpan =
        fromNode && toNode ? Math.max(0, layerRank(fromNode.layer) - layerRank(toNode.layer)) : 0;
      return {
        edge,
        cycleDelta: simulation.cycleDelta,
        inversionSpan,
        symbolCount: edge.symbols.length,
        affectedCount: simulation.affectedFiles.length,
        fromPath: pathOf(edge.from),
        toPath: pathOf(edge.to),
      };
    });

    scored.sort(
      (a, b) =>
        // 1. 能减少更多环分量的边优先（cycleDelta 越负越好）
        a.cycleDelta - b.cycleDelta ||
        // 2. 逆向跨层跨度越大越应该先拆
        b.inversionSpan - a.inversionSpan ||
        // 3. 引入符号越少，拆环成本越低
        a.symbolCount - b.symbolCount ||
        // 4. 波及文件越少越安全
        a.affectedCount - b.affectedCount ||
        // 5. 码点序兜底
        compareText(a.fromPath, b.fromPath) ||
        compareText(a.toPath, b.toPath),
    );

    const best = scored[0];
    if (!best) continue;
    const fromNode = nodeById.get(best.edge.from);
    const toNode = nodeById.get(best.edge.to);
    const isLayerInversion = best.inversionSpan > 0;

    recommendations.push({
      cycleFiles: [...cycle],
      edgeId: best.edge.id,
      fromPath: best.fromPath,
      toPath: best.toPath,
      line: best.edge.line,
      symbols: [...best.edge.symbols].sort(compareText),
      cycleDelta: best.cycleDelta,
      isLayerInversion,
      reason: buildReason(fromNode, toNode, best.edge.symbols, best.cycleDelta, isLayerInversion),
      action: buildAction(best.fromPath, best.toPath, best.edge.symbols, isLayerInversion),
    });
  }

  return recommendations;
}
