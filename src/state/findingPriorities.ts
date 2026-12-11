import { prioritizeFindings, type PrioritizedFinding } from '../core/audit/priority';
import type { ArchitectureGraph, Finding, SourceFile } from '../core/types';

interface PriorityCache {
  findings: Finding[];
  files: SourceFile[];
  result: readonly PrioritizedFinding[];
  measured: readonly PrioritizedFinding[];
}

// Store revisions replace these references. A graph that leaves the workspace can be collected.
const cache = new WeakMap<ArchitectureGraph, PriorityCache>();

function rankings(findings: Finding[], graph: ArchitectureGraph, files: SourceFile[]): PriorityCache {
  const previous = cache.get(graph);
  if (previous?.findings === findings && previous.files === files) return previous;
  const result = prioritizeFindings(findings, graph, files);
  const entry = { findings, files, result, measured: result.filter(({ finding }) => finding.origin !== 'semantic') };
  cache.set(graph, entry);
  return entry;
}

export function selectFindingPriorities(findings: Finding[], graph: ArchitectureGraph, files: SourceFile[]) {
  return rankings(findings, graph, files).result;
}

export function selectMeasuredPriorities(findings: Finding[], graph: ArchitectureGraph, files: SourceFile[]) {
  return rankings(findings, graph, files).measured;
}
