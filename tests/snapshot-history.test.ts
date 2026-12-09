import { beforeEach, describe, expect, it } from 'vitest';
import {
  appendHealthHistory,
  clearHealthMemory,
  readHealthHistory,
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
});
