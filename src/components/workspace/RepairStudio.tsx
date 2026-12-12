import { useState } from 'react';
import { isProviderReady, providerSummaryLabel } from '../../core/agent/providers';
import { useAppStore } from '../../state/store';
import { ContractPanel } from '../ContractPanel';
import { RepairAgentPanel } from '../RepairAgentPanel';
import { RepairScopePanel } from '../RepairScopePanel';
import { RepairSelectionPanel } from '../RepairSelectionPanel';

export function RepairStudio() {
  const session = useAppStore((state) => state.repairSession);
  const contract = useAppStore((state) => state.contract);
  const stale = useAppStore((state) => state.contractStale);
  const checked = useAppStore((state) => state.checkedIds.length);
  const modelConfig = useAppStore((state) => state.modelConfig);
  const compileContract = useAppStore((state) => state.compileContract);
  const openSettings = useAppStore((state) => state.openSettings);
  const setView = useAppStore((state) => state.setView);
  const [mode, setMode] = useState<'agent' | 'contract'>('agent');

  const stage = session ? (session.verification ? '已复检' : '待复检') : checked ? '待编译' : '待选择';
  const modelReady = isProviderReady(modelConfig);
  const needsCompile = checked > 0 && (!contract || stale);

  return (
    <div className="view-card repair-studio">
      <header className="view-head">
        <div>
          <h1>修复工作台</h1>
          <p>选择修复智能体开展可视化补丁核验，或编译 TRAE SOLO 契约交付执行。</p>
        </div>
        <div className="delivery-actions">
          <div className="repair-mode-switch" role="group" aria-label="修复工作台模式">
            <button
              type="button"
              className={mode === 'agent' ? 'on' : ''}
              aria-pressed={mode === 'agent'}
              onClick={() => setMode('agent')}
            >
              智能体可视化修复
            </button>
            <button
              type="button"
              className={mode === 'contract' ? 'on' : ''}
              aria-pressed={mode === 'contract'}
              onClick={() => setMode('contract')}
            >
              TRAE 契约文档
            </button>
          </div>
          {needsCompile && (
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                compileContract();
                setMode('contract');
              }}
            >
              编译 TRAE SOLO 契约
            </button>
          )}
          <button
            type="button"
            className="btn"
            title={providerSummaryLabel(modelConfig)}
            onClick={() => openSettings('model')}
          >
            {modelReady ? modelConfig.model : '配置模型'}
          </button>
          <span className="delivery-stage">{stage}</span>
          <button type="button" className="btn" onClick={() => setView('risks')}>
            风险中心
          </button>
        </div>
      </header>
      {mode === 'agent' ? (
        <div className="delivery-agent-shell">
          <RepairAgentPanel
            onCompileContract={() => {
              compileContract();
              setMode('contract');
            }}
          />
        </div>
      ) : (
        <div className="delivery-workspace">
          <div className="delivery-main">
            <ContractPanel />
          </div>
          <aside className="delivery-context" aria-label="契约上下文">
            <RepairSelectionPanel />
            {(checked > 0 || session) && <RepairScopePanel />}
          </aside>
        </div>
      )}
    </div>
  );
}
