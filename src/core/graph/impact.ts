import type { ArchitectureGraph, BlastRadius } from '../types';
import { traceDependencies, traceRoute, type TraceDirection } from './trace';

export type ImpactEvidence = 'ast-direct' | 'ast-transitive' | 'literal-inferred';

export interface ImpactPath {
  path: string[];
  evidence: ImpactEvidence;
  depth: number;
}

export interface InferredImpact {
  path: string;
  evidence: 'literal-inferred';
  reason: string;
}

export interface ImpactChain {
  targetPath: string;
  upstream: ImpactPath[];
  downstream: ImpactPath[];
  inferred: InferredImpact[];
}

/** Draw only verifiable edges. Literal matches keep their separate inferred provenance. */
export function buildImpactChain(graph: ArchitectureGraph, blast: BlastRadius): ImpactChain {
  const origin = blast.targetKind === 'package' ? `pkg:${blast.targetPath}` : `file:${blast.targetPath}`;
  const collect = (direction: TraceDirection, candidates: string[]): ImpactPath[] => {
    if (!candidates.length) return [];
    const trace = traceDependencies(graph, origin, direction, 'all');
    const result: ImpactPath[] = [];
    for (const path of [...new Set(candidates)].sort()) {
      const edges = traceRoute(trace, `file:${path}`, direction);
      if (!edges.length) continue;
      const ids = [edges[0].from, ...edges.map((edge) => edge.to)];
      result.push({
        path: ids.map((id) => id.replace(/^file:/, '')),
        evidence: edges.length === 1 ? 'ast-direct' : 'ast-transitive',
        depth: edges.length,
      });
    }
    return result;
  };
  const upstream = collect('upstream', [...blast.directImporters, ...blast.transitiveImporters]);
  const downstream = collect('downstream', [...blast.directDeps, ...blast.transitiveDeps]);

  return {
    targetPath: blast.targetPath,
    upstream,
    downstream,
    inferred: [...new Set(blast.sharedLiteralFiles)].sort().map((path) => ({
      path,
      evidence: 'literal-inferred',
      reason: '包含相同字面量；不是 import 证据，需人工确认语义关联',
    })),
  };
}
