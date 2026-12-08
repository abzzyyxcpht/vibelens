import { SEVERITY_LABEL } from '../core/types';
import type { Severity } from '../core/types';

export function SeverityChip({ severity }: { severity: Severity }) {
  return <span className={`stamp ${severity}`}>{SEVERITY_LABEL[severity]}</span>;
}
