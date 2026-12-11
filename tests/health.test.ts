import { describe, expect, it } from 'vitest';
import { snapshotKey } from '../src/core/health/key';
import {
  HEALTH_DIMENSION_ORDER,
  buildHealthPassport,
  computeHealthSnapshot,
  verdictOf,
} from '../src/core/health/metrics';
import { diffSnapshots } from '../src/core/health/snapshot';
import type {
  ArchitectureGraph,
  ArchitectureNode,
  DependencyRef,
  Finding,
  HealthSnapshot,
  SourceFile,
} from '../src/core/types';

function makeFile(path: string, content = 'const a = 1;\n'): SourceFile {
  return { path, content, bytes: content.length, language: 'ts' };
}

function makeNode(path: string): ArchitectureNode {
  return {
    id: `file:${path}`,
    path,
    kind: 'file',
    layer: 'logic',
    layerReason: 'test',
    loc: 1,
    fanIn: 0,
    fanOut: 0,
    hasJsx: false,
  };
}

function makeGraph(overrides: Partial<ArchitectureGraph> = {}): ArchitectureGraph {
  return {
    nodes: [makeNode('src/a.ts'), makeNode('src/b.ts')],
    edges: [{ id: 'e1', from: 'file:src/a.ts', to: 'file:src/b.ts', kind: 'import', symbols: [], line: 1 }],
    cycles: [],
    cycleMembers: [],
    cycleComponentCount: 0,
    cycleFileCount: 0,
    layerStats: {
      ui: { files: 0, loc: 0, edges: 0 },
      logic: { files: 2, loc: 2, edges: 1 },
      data: { files: 0, loc: 0, edges: 0 },
      external: { files: 0, loc: 0, edges: 0 },
    },
    entryPaths: [],
    unresolved: [],
    ...overrides,
  };
}

function makeFinding(
  partial: Partial<Finding> & Pick<Finding, 'severity' | 'category'>,
): Finding {
  return {
    id: 'f1',
    ruleId: 'TEST-001',
    cwe: 'CWE-1059',
    confidence: 'high',
    title: '测试缺陷',
    detail: '测试详情',
    file: 'src/a.ts',
    line: 1,
    column: 1,
    excerpt: 'const a = 1;',
    suggestion: '修复该缺陷。',
    scope: { kind: 'file' },
    origin: 'static',
    ...partial,
  };
}

function makeDependency(name: string): DependencyRef {
  return {
    name,
    version: '1.0.0',
    ecosystem: 'npm',
    manifestPath: 'package.json',
    line: 1,
    section: 'dependencies',
  };
}

function makeSnapshot(overrides: Partial<HealthSnapshot> = {}): HealthSnapshot {
  return {
    key: 'h-test',
    label: 'test',
    capturedAt: '2026-01-01T00:00:00.000Z',
    readiness: 80,
    dimensions: { security: 80, supply: 80, deploy: 80, architecture: 80, visual: 80 },
    blockers: 1,
    warnings: 2,
    missing: 0,
    findings: 3,
    files: 2,
    loc: 20,
    cycles: 0,
    unresolved: 0,
    packages: 2,
    riskyPackages: [],
    supplyBlockers: 0,
    supplyDegraded: false,
    preset: 'full',
    ...overrides,
  };
}

describe('health metrics', () => {
  it('keeps optional AI recommendations out of scores, counts and change history', () => {
    const ai = makeFinding({ id: 'ai-private', origin: 'semantic', severity: 'blocker', category: 'logic' });
    const snapshot = computeHealthSnapshot({ label: 'local', files: [makeFile(ai.file)], graph: makeGraph(),
      findings: [ai], dependencies: [], supplyDegraded: false, preset: 'full' });
    expect(snapshot.findings).toBe(0);
    expect(snapshot.readiness).toBe(100);
    expect(snapshot.findingIds).toEqual([]);
    expect(snapshot.findingFingerprints).toEqual([]);
    expect(snapshot.findingSeverities).toEqual({});
  });
  it('把五个维度按固定顺序与权重合成确定性的就绪分', () => {
    const input = {
      label: 'demo',
      files: [makeFile('src/a.ts'), makeFile('src/b.ts', 'export const b = 2;\n')],
      graph: makeGraph(),
      findings: [],
      dependencies: [] as DependencyRef[],
      supplyDegraded: false,
      preset: 'full',
    };
    const first = computeHealthSnapshot(input);
    const second = computeHealthSnapshot(input);

    expect(first.readiness).toBe(100);
    expect(first.dimensions).toEqual(second.dimensions);
    expect(first.readiness).toBe(second.readiness);
    expect(HEALTH_DIMENSION_ORDER).toEqual(['security', 'supply', 'deploy', 'architecture', 'visual']);
    expect(Object.keys(first.dimensions)).toEqual(HEALTH_DIMENSION_ORDER);
  });

  it('安全阻断把就绪分压到 64 门槛以内', () => {
    const snapshot = computeHealthSnapshot({
      label: 'demo',
      files: [makeFile('src/a.ts')],
      graph: makeGraph(),
      findings: [makeFinding({ severity: 'blocker', category: 'secret' })],
      dependencies: [],
      supplyDegraded: false,
      preset: 'full',
    });

    expect(snapshot.dimensions.security).toBe(82);
    expect(snapshot.blockers).toBe(1);
    expect(snapshot.readiness).toBe(64);
    expect(verdictOf(snapshot.readiness, snapshot.blockers)).toBe('revise');
  });

  it('供应链阻断把就绪分压到 74，并累计降级扣分', () => {
    const snapshot = computeHealthSnapshot({
      label: 'demo',
      files: [makeFile('src/a.ts')],
      graph: makeGraph(),
      findings: [
        makeFinding({
          severity: 'blocker',
          category: 'dependency',
          origin: 'supply',
          scope: { kind: 'package', packageName: 'event-stream' },
        }),
      ],
      dependencies: [makeDependency('event-stream')],
      supplyDegraded: true,
      preset: 'full',
    });

    expect(snapshot.supplyBlockers).toBe(1);
    expect(snapshot.riskyPackages).toEqual(['event-stream']);
    expect(snapshot.dimensions.supply).toBe(67);
    expect(snapshot.readiness).toBe(74);
    expect(verdictOf(snapshot.readiness, snapshot.blockers)).toBe('conditional');
  });

  it('放行结论按阻断数量与就绪分分层', () => {
    expect(verdictOf(90, 0)).toBe('pass');
    expect(verdictOf(85, 0)).toBe('pass');
    expect(verdictOf(70, 0)).toBe('conditional');
    expect(verdictOf(50, 0)).toBe('revise');
    expect(verdictOf(49, 0)).toBe('block');
    expect(verdictOf(90, 1)).toBe('conditional');
    expect(verdictOf(60, 1)).toBe('revise');
    expect(verdictOf(40, 2)).toBe('block');
  });

  it('同一组文件路径的顺序不影响快照指纹', () => {
    const forward = snapshotKey([makeFile('src/a.ts'), makeFile('src/b.ts')]);
    const backward = snapshotKey([makeFile('src/b.ts'), makeFile('src/a.ts')]);
    expect(forward).toBe(backward);
    expect(forward.startsWith('h-')).toBe(true);
  });
});

describe('health diff', () => {
  it('识别就绪分提升、阻断清零与风险包移除', () => {
    const previous = makeSnapshot({
      readiness: 60,
      blockers: 2,
      warnings: 4,
      riskyPackages: ['event-stream', 'left-pad'],
    });
    const current = makeSnapshot({ readiness: 82, blockers: 0, warnings: 1, riskyPackages: [] });
    const diff = diffSnapshots(previous, current);

    expect(diff.improved).toBe(true);
    expect(diff.readinessDelta).toBe(22);
    expect(diff.clearedBlockers).toBe(2);
    expect(diff.newBlockers).toBe(0);
    expect(diff.clearedWarnings).toBe(3);
    expect(diff.removedPackages).toEqual(['event-stream', 'left-pad']);
    expect(diff.addedPackages).toEqual([]);
  });

  it('指标变差时不标记为 improved', () => {
    const previous = makeSnapshot({ readiness: 80, blockers: 0 });
    const current = makeSnapshot({ readiness: 74, blockers: 1, riskyPackages: ['axios'] });
    const diff = diffSnapshots(previous, current);

    expect(diff.improved).toBe(false);
    expect(diff.readinessDelta).toBe(-6);
    expect(diff.newBlockers).toBe(1);
    expect(diff.addedPackages).toEqual(['axios']);
    expect(diff.detailAvailable).toBe(false);
  });

  it('返回真实的文件、依赖边与风险 ID 差异', () => {
    const previous = makeSnapshot({
      filePaths: ['src/a.ts'],
      edgeIds: ['edge-a'],
      findingIds: ['risk-a'],
    });
    const current = makeSnapshot({
      filePaths: ['src/a.ts', 'src/b.ts'],
      edgeIds: ['edge-b'],
      findingIds: ['risk-b'],
    });
    const diff = diffSnapshots(previous, current);

    expect(diff.detailAvailable).toBe(true);
    expect(diff.addedFiles).toEqual(['src/b.ts']);
    expect(diff.removedEdges).toEqual(['edge-a']);
    expect(diff.resolvedFindingIds).toEqual(['risk-a']);
    expect(diff.newFindingIds).toEqual(['risk-b']);
  });
});

describe('health passport', () => {
  it('输出五轴雷达与放行印章所需字段', () => {
    const passport = buildHealthPassport(makeSnapshot({ readiness: 86, blockers: 0, warnings: 0 }));

    expect(passport.readiness).toBe(86);
    expect(passport.verdict).toBe('pass');
    expect(passport.verdictLabel).toBe('可上线');
    expect(passport.sealLabel).toBe('PASS');
    expect(passport.axes.map((axis) => axis.label)).toEqual(['安全', '供应链', '部署', '架构健康', '视觉规范']);
    expect(passport.resolutions.length).toBeGreaterThan(0);
  });

  it('有阻断时给出 CONDITIONAL / REVISE / BLOCK 印章', () => {
    expect(buildHealthPassport(makeSnapshot({ readiness: 72, blockers: 1 })).sealLabel).toBe('CONDITIONAL');
    expect(buildHealthPassport(makeSnapshot({ readiness: 60, blockers: 1 })).sealLabel).toBe('REVISE');
    expect(buildHealthPassport(makeSnapshot({ readiness: 30, blockers: 3 })).sealLabel).toBe('BLOCK');
  });
});
