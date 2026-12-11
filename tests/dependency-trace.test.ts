import { describe, expect, it } from 'vitest';
import { traceDependencies, traceRoute } from '../src/core/graph/trace';
import { analyzeSample } from './helpers';
import { adjacentNode } from '../src/components/workspace/graphNavigation';

const { graph } = analyzeSample('xss-coupling-lab');
const a = 'file:src/state/session.js';

describe('architecture dependency tracing', () => {
  it('keeps arrow navigation in the current column or the next occupied layer', () => {
    const positions = [[0, 10], [0, 30], [150, 0], [150, 32], [300, 30]].map(([x, y], i) => ({ x, y, node: { id: String(i) } }));
    expect(adjacentNode(positions, positions[1], 'ArrowRight')).toBe('3');
    expect(adjacentNode(positions, positions[1], 'ArrowUp')).toBe('0');
    expect(adjacentNode(positions, positions[1], 'ArrowDown')).toBeUndefined();
    expect(adjacentNode(positions, positions[4], 'ArrowLeft')).toBe('3');
  });
  it('direct callers and dependencies match the actual directed edges', () => {
    for (const direction of ['upstream', 'downstream'] as const) {
      const inbound = direction === 'upstream';
      const expected = graph.edges.filter((e) => (inbound ? e.to : e.from) === a)
        .map((e) => inbound ? e.from : e.to).filter((id) => id !== a);
      expect(expected.length).toBeGreaterThan(0);
      expect(new Set(traceDependencies(graph, a, direction, 'direct').keys())).toEqual(new Set(expected));
    }
  });

  it('returns contiguous real import paths, stable through cycles and edges reordered', () => {
    for (const direction of ['upstream', 'downstream'] as const) {
      const trace = traceDependencies(graph, a, direction, 'all');
      const reordered = traceDependencies({ ...graph, edges: [...graph.edges].reverse() }, a, direction, 'all');
      expect(trace.has(a)).toBe(false);
      expect([...trace.values()].some((link) => link.depth > 1)).toBe(true);
      for (const [id, link] of trace) {
        const route = traceRoute(trace, id, direction);
        expect(route).toEqual(traceRoute(reordered, id, direction));
        expect(route).toHaveLength(link.depth);
        expect(route[0].from).toBe(direction === 'upstream' ? id : a);
        expect(route.at(-1)?.to).toBe(direction === 'upstream' ? a : id);
        route.forEach((edge, i) => {
          expect(graph.edges).toContain(edge);
          if (i > 0) expect(edge.from).toBe(route[i - 1].to);
        });
      }
    }
  });

  it('returns no invented route for an unrelated file', () => {
    const trace = traceDependencies(graph, a, 'upstream', 'all');
    expect(traceRoute(trace, 'file:unrelated', 'upstream')).toEqual([]);
  });
});
