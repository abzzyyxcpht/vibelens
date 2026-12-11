import { describe, expect, it } from 'vitest';
import type {
  ArchitectureEdge,
  ArchitectureGraph,
  ArchitectureNode,
  LayerId,
} from '../src/core/types';
import { simulateChange } from '../src/core/graph/simulate';
import type { SimulationChange, SimulationResult } from '../src/core/graph/simulate';

const A = 'file:src/a.ts';
const B = 'file:src/b.ts';
const C = 'file:src/c.ts';
const D = 'file:src/d.ts';
const E = 'file:src/e.ts';
const REACT = 'pkg:react';

function node(path: string, layer: LayerId): ArchitectureNode {
  return {
    id: `file:${path}`,
    path,
    kind: 'file',
    layer,
    layerReason: '测试合成节点',
    loc: 10,
    fanIn: 0,
    fanOut: 0,
    hasJsx: false,
  };
}

function edge(from: string, to: string, kind: ArchitectureEdge['kind'] = 'import'): ArchitectureEdge {
  return { id: `edge:${from}->${to}:${kind}`, from, to, kind, symbols: [], line: 1 };
}

/**
 * 最小合成图（边方向：from = 导入方）：
 *   e → a → b → c
 *           ↑   └→ d
 *           └────← d      （b ⇄ d 构成 1 个环分量）
 *   a → pkg:react
 */
function buildGraph(): ArchitectureGraph {
  return {
    nodes: [
      node('src/a.ts', 'ui'),
      node('src/b.ts', 'logic'),
      node('src/c.ts', 'data'),
      node('src/d.ts', 'logic'),
      node('src/e.ts', 'ui'),
    ],
    edges: [
      edge(A, B),
      edge(B, C),
      edge(B, D),
      edge(D, B),
      edge(E, A),
      edge(A, REACT, 'package'),
    ],
    cycles: [['src/b.ts', 'src/d.ts']],
    cycleMembers: ['src/b.ts', 'src/d.ts'],
    cycleComponentCount: 1,
    cycleFileCount: 2,
    layerStats: {
      ui: { files: 2, loc: 20, edges: 0 },
      logic: { files: 2, loc: 20, edges: 0 },
      data: { files: 1, loc: 10, edges: 0 },
      external: { files: 0, loc: 0, edges: 0 },
    },
    entryPaths: [],
    unresolved: [],
  };
}

function emptyGraph(): ArchitectureGraph {
  return {
    nodes: [],
    edges: [],
    cycles: [],
    cycleMembers: [],
    cycleComponentCount: 0,
    cycleFileCount: 0,
    layerStats: {
      ui: { files: 0, loc: 0, edges: 0 },
      logic: { files: 0, loc: 0, edges: 0 },
      data: { files: 0, loc: 0, edges: 0 },
      external: { files: 0, loc: 0, edges: 0 },
    },
    entryPaths: [],
    unresolved: [],
  };
}

/** 递归冻结，用来证明推演过程没有写入入参图。 */
function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
    Object.freeze(value);
  }
  return value;
}

const NOTICE = '模拟推演，不影响真实扫描/健康分';

describe('架构推演沙盘 simulateChange', () => {
  it('remove-node：连带删边、区分导入者与被依赖者，并真实打破依赖环', () => {
    const result = simulateChange(buildGraph(), { kind: 'remove-node', path: 'src/b.ts' });

    expect(result.simulated).toBe(true);
    // b 的关联边：a→b、b→c、b→d、d→b，共 4 条；e→a 与 a→pkg:react 不受影响。
    expect(result.removedEdges).toBe(4);
    expect(result.affectedFiles).toEqual(['src/a.ts', 'src/c.ts', 'src/d.ts']);
    expect(result.brokenImports).toEqual(['src/a.ts', 'src/d.ts']);
    expect(result.cycleDelta).toBe(-1);
    // 沿 from → to：b → c、b → d（d → b 已访问），故传播到 c 与 d。
    expect(result.riskPropagation).toEqual(['src/c.ts', 'src/d.ts']);
    expect(result.notes[0]).toContain(NOTICE);
    expect(result.notes.join('\n')).toContain('依赖环分量数 1 → 0');
  });

  it('remove-edge：只断指定边，两端计入受影响文件，环不受影响', () => {
    const result = simulateChange(buildGraph(), {
      kind: 'remove-edge',
      from: A,
      to: B,
    });

    expect(result.removedEdges).toBe(1);
    expect(result.affectedFiles).toEqual(['src/a.ts', 'src/b.ts']);
    expect(result.brokenImports).toEqual(['src/a.ts']);
    expect(result.cycleDelta).toBe(0);
    // 起点为两端 a、b，沿边方向可达 c、d。
    expect(result.riskPropagation).toEqual(['src/c.ts', 'src/d.ts']);
  });

  it('remove-edge：from / to 也接受裸文件路径', () => {
    const result = simulateChange(buildGraph(), {
      kind: 'remove-edge',
      from: 'src/a.ts',
      to: 'src/b.ts',
    });
    expect(result.removedEdges).toBe(1);
    expect(result.affectedFiles).toEqual(['src/a.ts', 'src/b.ts']);
  });

  it('remove-edge：边不存在时返回空结果且不抛错', () => {
    const result = simulateChange(buildGraph(), {
      kind: 'remove-edge',
      from: 'file:src/a.ts',
      to: 'file:src/c.ts',
    });
    expect(result.simulated).toBe(true);
    expect(result.removedEdges).toBe(0);
    expect(result.affectedFiles).toEqual([]);
    expect(result.brokenImports).toEqual([]);
    expect(result.cycleDelta).toBe(0);
    expect(result.riskPropagation).toEqual([]);
    expect(result.notes.join('\n')).toContain('未在图中找到边');
  });

  it('isolate-file：切断全部入边与出边，自身 import 也计入断裂', () => {
    const result = simulateChange(buildGraph(), { kind: 'isolate-file', path: 'src/b.ts' });

    expect(result.removedEdges).toBe(4);
    expect(result.affectedFiles).toEqual(['src/a.ts', 'src/c.ts', 'src/d.ts']);
    expect(result.brokenImports).toEqual(['src/a.ts', 'src/b.ts', 'src/d.ts']);
    expect(result.cycleDelta).toBe(-1);
    expect(result.riskPropagation).toEqual(['src/c.ts', 'src/d.ts']);
    expect(result.notes.join('\n')).toContain('隔离');
  });

  it('move-layer：不改图，只重算图层文件数与跨层边', () => {
    const result = simulateChange(buildGraph(), {
      kind: 'move-layer',
      path: 'src/b.ts',
      layer: 'ui',
    });

    expect(result.simulated).toBe(true);
    expect(result.removedEdges).toBe(0);
    expect(result.cycleDelta).toBe(0);
    expect(result.brokenImports).toEqual([]);
    // 受影响 = 被移动文件 + 其直接邻居 a / c / d。
    expect(result.affectedFiles).toEqual(['src/a.ts', 'src/b.ts', 'src/c.ts', 'src/d.ts']);
    // b 由 logic 移到 ui：logic 2 → 1，ui 2 → 3。
    expect(result.notes.join('\n')).toContain('业务逻辑 2 → 1');
    expect(result.notes.join('\n')).toContain('UI 门面 2 → 3');
    // 跨层边：变更前 a→b、b→c 共 2 条；b 换到 ui 后 a→b 变成同层，
    // 只剩 b→c、b→d、d→b 共 3 条。
    expect(result.notes.join('\n')).toContain('2 → 3');
    expect(result.notes.join('\n')).toContain('层级标注推演');
  });

  it('move-layer：目标层与当前层相同时无统计变化', () => {
    const result = simulateChange(buildGraph(), {
      kind: 'move-layer',
      path: 'src/b.ts',
      layer: 'logic',
    });
    expect(result.removedEdges).toBe(0);
    expect(result.cycleDelta).toBe(0);
    expect(result.affectedFiles).toEqual(['src/a.ts', 'src/b.ts', 'src/c.ts', 'src/d.ts']);
    expect(result.notes.join('\n')).toContain('目标层与当前层相同');
  });

  it('空图：四种变更都返回空结果且不抛错', () => {
    const changes: SimulationChange[] = [
      { kind: 'remove-node', path: 'src/a.ts' },
      { kind: 'remove-edge', from: A, to: B },
      { kind: 'isolate-file', path: 'src/a.ts' },
      { kind: 'move-layer', path: 'src/a.ts', layer: 'data' },
    ];
    for (const change of changes) {
      const result = simulateChange(emptyGraph(), change);
      expect(result.simulated).toBe(true);
      expect(result.affectedFiles).toEqual([]);
      expect(result.brokenImports).toEqual([]);
      expect(result.removedEdges).toBe(0);
      expect(result.cycleDelta).toBe(0);
      expect(result.riskPropagation).toEqual([]);
      expect(result.notes[0]).toContain(NOTICE);
    }
  });

  it('不存在的节点：三种按路径寻址的变更都返回空结果且不抛错', () => {
    const changes: SimulationChange[] = [
      { kind: 'remove-node', path: 'src/ghost.ts' },
      { kind: 'isolate-file', path: 'src/ghost.ts' },
      { kind: 'move-layer', path: 'src/ghost.ts', layer: 'ui' },
    ];
    for (const change of changes) {
      const result = simulateChange(buildGraph(), change);
      expect(result.simulated).toBe(true);
      expect(result.affectedFiles).toEqual([]);
      expect(result.removedEdges).toBe(0);
      expect(result.cycleDelta).toBe(0);
      expect(result.notes.join('\n')).toContain('未在图中找到文件节点');
    }
  });

  it('确定性：同一输入重复推演结果完全一致', () => {
    const change: SimulationChange = { kind: 'remove-node', path: 'src/b.ts' };
    const first = simulateChange(buildGraph(), change);
    const second = simulateChange(buildGraph(), change);
    expect(second).toEqual(first);
  });

  it('纯度：入参图被深冻结时推演照常运行，且内容逐字节不变', () => {
    const frozen = deepFreeze(buildGraph());
    const before = JSON.stringify(frozen);
    const changes: SimulationChange[] = [
      { kind: 'remove-node', path: 'src/b.ts' },
      { kind: 'remove-edge', from: A, to: B },
      { kind: 'isolate-file', path: 'src/b.ts' },
      { kind: 'move-layer', path: 'src/b.ts', layer: 'external' },
    ];
    const results: SimulationResult[] = [];
    for (const change of changes) {
      results.push(simulateChange(frozen, change));
    }
    expect(results.every((item) => item.simulated)).toBe(true);
    expect(JSON.stringify(frozen)).toBe(before);
  });

  it('所有变更类型都带模拟声明文案', () => {
    const changes: SimulationChange[] = [
      { kind: 'remove-node', path: 'src/b.ts' },
      { kind: 'remove-edge', from: A, to: B },
      { kind: 'isolate-file', path: 'src/b.ts' },
      { kind: 'move-layer', path: 'src/b.ts', layer: 'data' },
    ];
    for (const change of changes) {
      const result = simulateChange(buildGraph(), change);
      expect(result.notes.some((note) => note.includes(NOTICE))).toBe(true);
      expect(result.notes.join('\n')).toContain('from 是导入方');
    }
  });
});
