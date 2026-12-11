import { useAppStore } from '../../state/store';
import { ContractPanel } from '../ContractPanel';
import { RepairScopePanel } from '../RepairScopePanel';
import { RepairSelectionPanel } from '../RepairSelectionPanel';

export function RepairStudio() {
  const session = useAppStore((state) => state.repairSession);
  const checked = useAppStore((state) => state.checkedIds.length);
  const setView = useAppStore((state) => state.setView);
  const stage = session ? (session.verification ? '已复检' : '待复检') : checked ? '待编译' : '待选择';
  return (
    <div className="view-card repair-studio">
      <header className="view-head">
        <div>
          <h1>修复工作台</h1>
          <p>从风险证据确定修改边界，再以同一份契约复检。</p>
        </div>
        <div className="delivery-actions">
          <span className="delivery-stage">{stage}</span>
          <button className="btn" onClick={() => setView('risks')}>
            风险中心
          </button>
        </div>
      </header>
      <div className="delivery-workspace">
        <div className="delivery-main">
          <ContractPanel />
        </div>
        <aside className="delivery-context" aria-label="契约上下文">
          <RepairSelectionPanel />
          {(checked > 0 || session) && <RepairScopePanel />}
        </aside>
      </div>
    </div>
  );
}
