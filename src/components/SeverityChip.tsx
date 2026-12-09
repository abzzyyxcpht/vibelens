import { SEVERITY_LABEL } from '../core/types';
import type { Severity } from '../core/types';

const SEVERITY_HINT: Record<Severity, string> = {
  blocker: '阻断：上线前必须修复',
  warning: '警示：建议修复，可能影响安全、稳定性或可维护性',
  missing: '缺失：信息不足、占位实现或空壳代码',
};

export function SeverityChip({ severity }: { severity: Severity }) {
  return (
    <span className={`stamp ${severity}`} title={SEVERITY_HINT[severity]}>
      {SEVERITY_LABEL[severity]}
    </span>
  );
}
