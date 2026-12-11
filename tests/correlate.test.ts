import { describe, expect, it } from 'vitest';
import { correlateFindings } from '../src/core/audit/correlate';
import type { ArchitectureEdge, ArchitectureGraph, Finding, Severity, SourceFile } from '../src/core/types';

/** 构造最小 Finding：只填聚类用得到的字段，其余给合法默认值。 */
function makeFinding(id: string, file: string, ruleId: string, severity: Severity = 'warning'): Finding {
  return {
    id,
    ruleId,
    category: 'xss',
    cwe: 'CWE-79',
    severity,
    confidence: 'high',
    title: `风险 ${id}`,
    detail: '合成测试风险',
    file,
    line: 1,
    column: 1,
    excerpt: '',
    suggestion: '',
    scope: { kind: 'file' },
    origin: 'static',
  };
}

/** 构造最小架构图：边为 [from, to] 路径对，cycles 为 SCC 文件列表。 */
function makeGraph(edges: Array<[string, string]>, cycles: string[][] = []): ArchitectureGraph {
  const paths = new Set<string>();
  for (const [from, to] of edges) {
    paths.add(from);
    paths.add(to);
  }
  for (const cycle of cycles) {
    for (const path of cycle) paths.add(path);
  }
  const nodes = [...paths].sort().map((path) => ({
    id: `file:${path}`,
    path,
    kind: 'file' as const,
    layer: 'logic' as const,
    layerReason: '测试节点',
    loc: 10,
    fanIn: 0,
    fanOut: 0,
    hasJsx: false,
  }));
  const graphEdges: ArchitectureEdge[] = edges.map(([from, to], index) => ({
    id: `edge-${index}`,
    from: `file:${from}`,
    to: `file:${to}`,
    kind: 'import',
    symbols: [],
    line: 1,
  }));
  const emptyStat = () => ({ files: 0, loc: 0, edges: 0 });
  return {
    nodes,
    edges: graphEdges,
    cycles,
    cycleMembers: cycles.flat(),
    cycleComponentCount: cycles.length,
    cycleFileCount: new Set(cycles.flat()).size,
    layerStats: { ui: emptyStat(), logic: emptyStat(), data: emptyStat(), external: emptyStat() },
    entryPaths: [],
    unresolved: [],
  };
}

function makeFiles(paths: string[]): SourceFile[] {
  return paths.map((path) => ({
    path,
    content: 'export const value = 1;\n',
    bytes: 24,
    language: 'ts',
  }));
}

/** 深冻结：任何对入参的写操作都会抛错，用来验证纯函数语义。 */
function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
    Object.freeze(value);
  }
  return value;
}

const SEVERITY_RANK: Record<Severity, number> = { blocker: 0, warning: 1, missing: 2 };

describe('风险根因聚类', () => {
  it('同一文件内 >=2 条风险聚合为 file 簇，并取簇内最高严重度', () => {
    const graph = makeGraph([
      ['src/hub.ts', 'src/core.ts'],
      ['src/x.ts', 'src/hub.ts'],
      ['src/y.ts', 'src/hub.ts'],
    ]);
    const files = makeFiles(['src/hub.ts', 'src/core.ts', 'src/x.ts', 'src/y.ts']);
    const findings = [
      makeFinding('f1', 'src/hub.ts', 'XSS-001', 'blocker'),
      makeFinding('f2', 'src/hub.ts', 'DEP-002', 'warning'),
    ];

    const clusters = correlateFindings(findings, graph, files);
    const fileClusters = clusters.filter((cluster) => cluster.kind === 'file');

    expect(fileClusters).toHaveLength(1);
    expect(fileClusters[0]).toMatchObject({
      kind: 'file',
      rootFile: 'src/hub.ts',
      severity: 'blocker',
      findingIds: ['f1', 'f2'],
    });
    expect(fileClusters[0]!.title).toContain('src/hub.ts');
    expect(fileClusters[0]!.reason).toContain('同一文件');
    expect(fileClusters[0]!.id).toMatch(/^cluster-/);
  });

  it('同一 ruleId 前缀（"-" 之前）聚合为 rule 簇', () => {
    const graph = makeGraph([['src/hub.ts', 'src/core.ts']]);
    const files = makeFiles(['src/hub.ts', 'src/core.ts']);
    const findings = [
      makeFinding('f1', 'src/hub.ts', 'XSS-001', 'blocker'),
      makeFinding('f3', 'src/core.ts', 'XSS-003', 'warning'),
      makeFinding('f4', 'src/core.ts', 'DEP-001', 'warning'),
    ];

    const clusters = correlateFindings(findings, graph, files);
    const ruleClusters = clusters.filter((cluster) => cluster.kind === 'rule');

    expect(ruleClusters).toHaveLength(1);
    expect(ruleClusters[0]).toMatchObject({
      kind: 'rule',
      severity: 'blocker',
      findingIds: ['f1', 'f3'],
    });
    expect(ruleClusters[0]!.title).toContain('XSS');
    expect(ruleClusters[0]!.reason).toContain('2 个文件');
  });

  it('同一 SCC 环内文件的风险聚合为 cycle 簇', () => {
    const graph = makeGraph(
      [
        ['src/a.ts', 'src/b.ts'],
        ['src/b.ts', 'src/a.ts'],
      ],
      [['src/b.ts', 'src/a.ts']],
    );
    const files = makeFiles(['src/a.ts', 'src/b.ts']);
    const findings = [
      makeFinding('g1', 'src/a.ts', 'DEP-001', 'blocker'),
      makeFinding('g2', 'src/b.ts', 'DEP-002', 'warning'),
    ];

    const clusters = correlateFindings(findings, graph, files);
    const cycleClusters = clusters.filter((cluster) => cluster.kind === 'cycle');

    expect(cycleClusters).toHaveLength(1);
    expect(cycleClusters[0]).toMatchObject({
      kind: 'cycle',
      severity: 'blocker',
      findingIds: ['g1', 'g2'],
      // 两个文件各 1 条风险，并列时取路径字典序最小者
      rootFile: 'src/a.ts',
    });
    expect(cycleClusters[0]!.reason).toContain('强连通分量');
  });

  it('Blast Radius 受影响文件 Jaccard >= 0.5 的风险合并为 impact 簇', () => {
    // hub 被 x / y 引用并依赖 core：hub 与 core 的影响面并集 4 个文件、交集 2 个
    const graph = makeGraph([
      ['src/hub.ts', 'src/core.ts'],
      ['src/x.ts', 'src/hub.ts'],
      ['src/y.ts', 'src/hub.ts'],
    ]);
    const files = makeFiles(['src/hub.ts', 'src/core.ts', 'src/x.ts', 'src/y.ts']);
    const findings = [
      makeFinding('f1', 'src/hub.ts', 'XSS-001', 'blocker'),
      makeFinding('f3', 'src/core.ts', 'DEP-003', 'blocker'),
    ];

    const clusters = correlateFindings(findings, graph, files);
    const impactClusters = clusters.filter((cluster) => cluster.kind === 'impact');

    expect(impactClusters).toHaveLength(1);
    expect(impactClusters[0]).toMatchObject({
      kind: 'impact',
      severity: 'blocker',
      findingIds: ['f1', 'f3'],
      rootFile: 'src/hub.ts',
    });
    expect(impactClusters[0]!.reason).toContain('Jaccard');
  });

  it('空输入与孤立风险不产生任何簇', () => {
    const graph = makeGraph([['src/hub.ts', 'src/core.ts']]);
    const files = makeFiles(['src/hub.ts', 'src/core.ts', 'src/leaf.ts']);

    expect(correlateFindings([], graph, files)).toEqual([]);
    expect(correlateFindings([makeFinding('solo', 'src/leaf.ts', 'LOGIC-010')], graph, files)).toEqual([]);
  });

  it('不产生重复簇：ID 唯一、同 kind 下成员集合不重复、单条风险不成簇', () => {
    const graph = makeGraph([
      ['src/hub.ts', 'src/core.ts'],
      ['src/x.ts', 'src/hub.ts'],
      ['src/y.ts', 'src/hub.ts'],
    ]);
    const files = makeFiles(['src/hub.ts', 'src/core.ts', 'src/x.ts', 'src/y.ts', 'src/leaf.ts']);
    const findings = [
      makeFinding('f1', 'src/hub.ts', 'XSS-001', 'blocker'),
      makeFinding('f2', 'src/hub.ts', 'DEP-002', 'warning'),
      makeFinding('f3', 'src/core.ts', 'XSS-003', 'blocker'),
      makeFinding('f4', 'src/leaf.ts', 'LOGIC-010', 'warning'),
    ];

    const clusters = correlateFindings(findings, graph, files);

    expect(new Set(clusters.map((cluster) => cluster.id)).size).toBe(clusters.length);
    expect(clusters.every((cluster) => cluster.findingIds.length >= 2)).toBe(true);
    expect(clusters.every((cluster) => !cluster.findingIds.includes('f4'))).toBe(true);

    const signatures = clusters.map((cluster) => `${cluster.kind}|${[...cluster.findingIds].sort().join(',')}`);
    expect(new Set(signatures).size).toBe(signatures.length);

    for (let i = 1; i < clusters.length; i += 1) {
      const previous = clusters[i - 1]!;
      const current = clusters[i]!;
      const bySeverity = SEVERITY_RANK[previous.severity] - SEVERITY_RANK[current.severity];
      expect(bySeverity).toBeLessThanOrEqual(0);
      if (bySeverity === 0) {
        expect(previous.findingIds.length).toBeGreaterThanOrEqual(current.findingIds.length);
      }
    }
  });

  it('确定性：同输入两次一致，输入顺序打乱后仍一致', () => {
    const graph = makeGraph([
      ['src/hub.ts', 'src/core.ts'],
      ['src/x.ts', 'src/hub.ts'],
      ['src/y.ts', 'src/hub.ts'],
    ]);
    const files = makeFiles(['src/hub.ts', 'src/core.ts', 'src/x.ts', 'src/y.ts']);
    const findings = [
      makeFinding('f1', 'src/hub.ts', 'XSS-001', 'blocker'),
      makeFinding('f2', 'src/hub.ts', 'DEP-002', 'warning'),
      makeFinding('f3', 'src/core.ts', 'XSS-003', 'blocker'),
    ];

    const first = correlateFindings(findings, graph, files);
    const second = correlateFindings(findings, graph, files);
    const shuffled = correlateFindings([...findings].reverse(), graph, files);

    expect(first).toEqual(second);
    expect(first).toEqual(shuffled);
    expect(findings.map((finding) => finding.id)).toEqual(['f1', 'f2', 'f3']);
  });

  it('不修改输入：深冻结后仍可正常计算', () => {
    const graph = makeGraph([['src/a.ts', 'src/b.ts']], [['src/a.ts', 'src/b.ts']]);
    const files = makeFiles(['src/a.ts', 'src/b.ts']);
    const findings = [
      makeFinding('f1', 'src/a.ts', 'DEP-001', 'blocker'),
      makeFinding('f2', 'src/b.ts', 'DEP-002', 'warning'),
    ];
    const frozenFindings = deepFreeze(findings);
    const frozenGraph = deepFreeze(graph);
    const frozenFiles = deepFreeze(files);

    const clusters = correlateFindings(frozenFindings, frozenGraph, frozenFiles);

    expect(clusters.length).toBeGreaterThan(0);
    expect(clusters.map((cluster) => cluster.kind)).toContain('cycle');
  });
});
