import type { HealthVerdict } from '../types';
import { scoreHealth, verdictOf, type HealthInput } from './metrics';

export interface FixProjection {
  before: number;
  after: number;
  blockersCleared: number;
  warningsCleared: number;
  remainingBlockers: number;
  checked: number;
  verdictAfter: HealthVerdict;
}

/** 修复收益预演：用与健康快照完全相同的评分口径，重算清除勾选缺陷后的得分。 */
export function projectFixImpact(input: HealthInput, checkedIds: string[]): FixProjection {
  const checked = new Set(checkedIds);
  const before = scoreHealth(input, input.findings);
  const remaining = input.findings.filter((finding) => !checked.has(finding.id));
  const after = scoreHealth(input, remaining);
  const cleared = input.findings.filter((finding) => checked.has(finding.id));
  return {
    before: before.readiness,
    after: after.readiness,
    blockersCleared: cleared.filter((finding) => finding.severity === 'blocker').length,
    warningsCleared: cleared.filter((finding) => finding.severity === 'warning').length,
    remainingBlockers: after.blockers,
    checked: cleared.length,
    verdictAfter: verdictOf(after.readiness, after.blockers),
  };
}
