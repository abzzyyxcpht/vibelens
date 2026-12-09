import { useAppStore } from '../../state/store';
import { DefectPanel } from '../DefectPanel';

export function RiskCenter() {
  const findings = useAppStore((state) => state.findings);
  const checkedIds = useAppStore((state) => state.checkedIds);
  const setView = useAppStore((state) => state.setView);
  const blockers = findings.filter((item) => item.severity === 'blocker').length;

  return (
    <div className="view-card risk-center">
      <header className="view-head">
        <div>
          <span className="view-kicker">RISK CENTER</span>
          <h1>风险中心</h1>
          <p>按严重度过滤、检索并勾选缺陷；进入修复工作室生成 TRAE 契约。</p>
        </div>
        <div className="view-actions">
          <span className="view-count">
            {findings.length} 条 · {blockers} 阻断
          </span>
          <button className="btn primary" type="button" onClick={() => setView('repair')}>
            修复工作室{checkedIds.length > 0 ? ` (${checkedIds.length})` : ''}
          </button>
        </div>
      </header>
      <div className="view-body">
        <DefectPanel />
      </div>
    </div>
  );
}
