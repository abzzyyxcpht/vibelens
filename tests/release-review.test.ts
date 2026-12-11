import { describe, expect, it } from 'vitest';
import { buildReleaseReview } from '../src/core/health/releaseReview';
import { computeHealthSnapshot } from '../src/core/health/metrics';
import { analyzeSample } from './helpers';

function cleanSnapshot() {
  const { files, graph } = analyzeSample('ghpages-hollow-launch');
  return computeHealthSnapshot({
    files,
    graph,
    findings: [],
    dependencies: [],
    label: '本地测试',
    preset: 'full',
    supplyDegraded: false,
  });
}

describe('发布判断', () => {
  it('高分与零阻断不能代替移动端实测或在线证据', () => {
    const snapshot = cleanSnapshot();
    const review = buildReleaseReview(snapshot, [], 'offline');
    expect(review.checks.find((item) => item.id === 'mobile')?.status).toBe('unchecked');
    expect(review.checks.find((item) => item.id === 'supply')?.status).toBe('unchecked');
    expect(review.verdict).not.toBe('全部检查通过');
  });
  it('安全专用规则集不把功能与视觉标记为通过', () => {
    const review = buildReleaseReview({ ...cleanSnapshot(), preset: 'security' }, [], 'ready');
    expect(
      review.checks
        .filter((item) => ['deploy', 'visual', 'functional'].includes(item.id))
        .map((item) => item.status),
    ).toEqual(['unchecked', 'unchecked', 'unchecked']);
  });
  it('没有健康快照时所有项均等待证据', () => {
    expect(buildReleaseReview(null, [], 'ready').counts).toEqual({ pass: 0, risk: 0, unchecked: 7 });
  });
  it('可选语义建议不会改变基础发布检查', () => {
    const { audit } = analyzeSample('saas-ops-console');
    const recommendation = { ...audit.findings[0], origin: 'semantic' as const };
    const snapshot = cleanSnapshot();
    expect(buildReleaseReview(snapshot, [recommendation], 'ready')).toEqual(
      buildReleaseReview(snapshot, [], 'ready'),
    );
  });
});
