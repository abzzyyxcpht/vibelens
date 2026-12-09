import { useAppStore } from '../../state/store';
import { ContractPanel } from '../ContractPanel';

export function RepairStudio() {
  const contract = useAppStore((state) => state.contract);
  const checkedIds = useAppStore((state) => state.checkedIds);
  const desktop = useAppStore((state) => state.desktop);
  const setView = useAppStore((state) => state.setView);

  return (
    <div className="view-card repair-studio">
      <header className="view-head">
        <div>
          <span className="view-kicker">REPAIR STUDIO</span>
          <h1>修复工作室</h1>
          <p>
            {checkedIds.length > 0
              ? `已勾选 ${checkedIds.length} 条缺陷 · 编译最小修改 Diff 与执行边界`
              : '先在风险中心勾选缺陷，再编译 TRAE SOLO 修复契约'}
          </p>
        </div>
        <div className="view-actions">
          {contract && <span className="view-count mono">{contract.contractId}</span>}
          {desktop && <span className="view-count">桌面写入可用</span>}
          <button className="btn" type="button" onClick={() => setView('risks')}>
            返回风险中心
          </button>
        </div>
      </header>
      <div className="view-body">
        <ContractPanel />
      </div>
    </div>
  );
}
