import { describe, expect, it } from 'vitest';
import { computeBlastRadius } from '../src/core/graph/blastRadius';
import { findCycles } from '../src/core/graph/cycles';
import { analyzeSample } from './helpers';

describe('cycle / SCC statistics', () => {
  it('returns one SCC for a three-node cycle and never duplicates members', () => {
    const paths = ['a.js', 'b.js', 'c.js', 'd.js'];
    const adjacency = new Map<string, string[]>([
      ['a.js', ['b.js']],
      ['b.js', ['c.js']],
      ['c.js', ['a.js']],
      ['d.js', ['a.js']],
    ]);
    const cycles = findCycles(paths, adjacency);
    const flat = cycles.flat();
    expect(cycles).toHaveLength(1);
    expect(cycles[0]).toEqual(['a.js', 'b.js', 'c.js']);
    expect(flat).toHaveLength(3);
    expect(new Set(flat).size).toBe(3);
  });

  it('counts the real xss sample once: 1 SCC / 3 unique files', () => {
    const analysis = analyzeSample('xss-coupling-lab');
    expect(analysis.parseErrors).toHaveLength(0);
    expect(analysis.graph.cycleComponentCount).toBe(1);
    expect(analysis.graph.cycleFileCount).toBe(3);
    expect(analysis.graph.cycleMembers).toHaveLength(3);
    expect(analysis.graph.cycles.flat()).toHaveLength(3);
    expect(new Set(analysis.graph.cycles.flat()).size).toBe(3);
    expect(analysis.graph.cycles[0]).toEqual([
      'src/lib/api.js',
      'src/state/permissions.js',
      'src/state/session.js',
    ]);

    const finding = analysis.audit.findings.find((item) => item.ruleId === 'XSS-001');
    expect(finding).toBeTruthy();
    const blast = computeBlastRadius(analysis.graph, analysis.files, finding!.file, finding!);
    expect(blast.metrics.cycleMembers).toBe(3);
  });

  it('keeps self-loops as a single unique file', () => {
    const cycles = findCycles(['self.js'], new Map([['self.js', ['self.js']]]));
    expect(cycles).toHaveLength(1);
    expect(cycles.flat()).toEqual(['self.js']);
  });
});
