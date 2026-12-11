import { beforeEach, describe, expect, it } from 'vitest';
import {
  appendHealthHistory,
  clearHealthMemory,
  readHealthHistory,
  diffSnapshots,
} from '../src/core/health/snapshot';
import type { HealthDimension, HealthSnapshot } from '../src/core/types';

function makeSnapshot(readiness: number, capturedAt: string, key = 'project-a'): HealthSnapshot {
  const dimensions: Record<HealthDimension, number> = {
    security: readiness,
    supply: readiness,
    deploy: readiness,
    architecture: readiness,
    visual: readiness,
  };
  return {
    key,
    label: 'project-a',
    capturedAt,
    readiness,
    dimensions,
    blockers: 0,
    warnings: 0,
    missing: 0,
    findings: 0,
    files: 3,
    loc: 40,
    cycles: 0,
    unresolved: 0,
    packages: 1,
    riskyPackages: [],
    supplyBlockers: 0,
    supplyDegraded: false,
    preset: 'full',
  };
}

describe('健康快照历史', () => {
  beforeEach(() => {
    clearHealthMemory();
  });

  it('同一状态重复写入只保留一条，并记录后续变化', async () => {
    await appendHealthHistory(makeSnapshot(64, '2026-12-08T10:00:00.000Z'));
    await appendHealthHistory(makeSnapshot(64, '2026-12-08T10:01:00.000Z'));
    expect(await readHealthHistory('project-a')).toHaveLength(1);

    await appendHealthHistory(makeSnapshot(80, '2026-12-08T10:02:00.000Z'));
    const history = await readHealthHistory('project-a');
    expect(history).toHaveLength(2);
    expect(history[0].readiness).toBe(64);
    expect(history[1].readiness).toBe(80);
  });

  it('按最近 N 条读取，时间升序', async () => {
    await appendHealthHistory(makeSnapshot(60, '2026-12-08T10:00:00.000Z'));
    await appendHealthHistory(makeSnapshot(70, '2026-12-08T10:01:00.000Z'));
    await appendHealthHistory(makeSnapshot(90, '2026-12-08T10:02:00.000Z'));
    const latestTwo = await readHealthHistory('project-a', 2);
    expect(latestTwo).toHaveLength(2);
    expect(latestTwo[0].readiness).toBe(70);
    expect(latestTwo[1].readiness).toBe(90);
  });

  it('不同项目历史互相隔离', async () => {
    await appendHealthHistory(makeSnapshot(50, '2026-12-08T10:00:00.000Z', 'project-a'));
    await appendHealthHistory(makeSnapshot(95, '2026-12-08T10:00:00.000Z', 'project-b'));
    expect((await readHealthHistory('project-a'))[0].readiness).toBe(50);
    expect((await readHealthHistory('project-b'))[0].readiness).toBe(95);
  });

  it('相同路径集合、相同分数的两个项目独立写入，不能相互去重', async () => {
    const first = { ...makeSnapshot(88, '2026-12-08T10:00:00Z'), projectId: 'folder:A' };
    const other = { ...first, projectId: 'folder:B', capturedAt: '2026-12-08T10:01:00Z' };
    await Promise.all([appendHealthHistory(first), appendHealthHistory(other), appendHealthHistory(other)]);
    expect(await readHealthHistory(first.key, 30, { projectId: first.projectId })).toEqual([first]);
    expect(await readHealthHistory(other.key, 30, { projectId: other.projectId })).toEqual([other]);
  });

  it('逐风险等级比较仅使用两侧都记录的同一身份，旧快照不推断', () => {
    const first = { ...makeSnapshot(88, '2026-12-08T10:00:00Z'), findingSeverities: { a: 'warning' as const } };
    const second = { ...first, findingSeverities: { a: 'blocker' as const, b: 'missing' as const } };
    expect(diffSnapshots(first, second).severityChanges).toEqual([{ id: 'a', before: 'warning', after: 'blocker' }]);
    expect(diffSnapshots({ ...first, findingSeverities: undefined }, second).severityChanges).toBeUndefined();
  });

  it('按 projectId 合并不同 revision，并通过旧别名去重', async () => {
    const first = {
      ...makeSnapshot(64, '2026-12-08T10:00:00.000Z', 'revision-a'),
      projectId: 'sample:demo',
      filePaths: ['src/a.ts'],
      findingIds: ['XSS-001:src/a.ts:1:1'],
    };
    const second = {
      ...makeSnapshot(80, '2026-12-08T10:01:00.000Z', 'revision-b'),
      projectId: 'sample:demo',
      filePaths: ['src/a.ts', 'src/b.ts'],
      findingIds: [],
    };
    await appendHealthHistory(first);
    await appendHealthHistory(second);

    const history = await readHealthHistory('revision-b', 30, {
      projectId: 'sample:demo',
      aliases: ['revision-a'],
    });
    expect(history.map((item) => item.key)).toEqual(['revision-a', 'revision-b']);
  });

  it('汇总值相同但明细变化时仍记录新快照', async () => {
    await appendHealthHistory({
      ...makeSnapshot(80, '2026-12-08T10:00:00.000Z', 'same-summary'),
      filePaths: ['src/a.ts'],
    });
    await appendHealthHistory({
      ...makeSnapshot(80, '2026-12-08T10:01:00.000Z', 'same-summary'),
      filePaths: ['src/a.ts', 'src/b.ts'],
    });
    expect(await readHealthHistory('same-summary')).toHaveLength(2);
  });
});
