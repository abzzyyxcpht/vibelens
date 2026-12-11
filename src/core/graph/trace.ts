import type { ArchitectureEdge, ArchitectureGraph } from '../types';

export type TraceDirection = 'upstream' | 'downstream';
export type TraceDepth = 'direct' | 'all';

export interface TraceLink {
  previous: string;
  edge: ArchitectureEdge;
  depth: number;
}

/** Each recorded step points to an actual edge. Keep one predecessor per node, even in a cycle. */
export function traceDependencies(
  graph: ArchitectureGraph, origin: string, direction: TraceDirection, depth: TraceDepth,
): Map<string, TraceLink> {
  const adjacency = new Map<string, ArchitectureEdge[]>();
  for (const edge of graph.edges) {
    const from = direction === 'upstream' ? edge.to : edge.from;
    const edges = adjacency.get(from);
    if (edges) edges.push(edge);
    else adjacency.set(from, [edge]);
  }
  const result = new Map<string, TraceLink>();
  const queue = [origin];
  for (let i = 0; i < queue.length; i += 1) {
    const current = queue[i];
    const distance = (result.get(current)?.depth ?? 0) + 1;
    const edges = adjacency.get(current) ?? [];
    // Tie-break equal-length paths independently of parser traversal order.
    edges.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    for (const edge of edges) {
      const next = direction === 'upstream' ? edge.from : edge.to;
      if (next === origin || result.has(next)) continue;
      result.set(next, { previous: current, edge, depth: distance });
      if (depth === 'all') queue.push(next);
    }
  }
  return result;
}

/** Edges appear in source-import order for both callers and dependencies. */
export function traceRoute(trace: Map<string, TraceLink>, target: string, direction: TraceDirection): ArchitectureEdge[] {
  const edges: ArchitectureEdge[] = [];
  for (let link = trace.get(target); link; link = trace.get(link.previous)) edges.push(link.edge);
  return direction === 'upstream' ? edges : edges.reverse();
}
