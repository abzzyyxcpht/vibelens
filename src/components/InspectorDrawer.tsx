import { useAppStore } from '../state/store';
import { BlastRadiusPanel } from './BlastRadiusPanel';
import { ContractPanel } from './ContractPanel';
import { DefectPanel } from './DefectPanel';

export function InspectorDrawer() {
  const tab = useAppStore((state) => state.tab);
  const setTab = useAppStore((state) => state.setTab);
  const findings = useAppStore((state) => state.findings);
  const blast = useAppStore((state) => state.blast);
  const checkedIds = useAppStore((state) => state.checkedIds);

  return (
    <aside className="inspector">
      <div className="tabs" role="tablist" aria-label="缺陷、冲击波与契约">
        <button
          className={`tab ${tab === 'defects' ? 'active' : ''}`}
          type="button"
          role="tab"
          aria-selected={tab === 'defects'}
          onClick={() => setTab('defects')}
        >
          <span className="tab-index">01</span>
          缺陷溯源
          <span className="tab-count" key={`findings-${findings.length}`}>
            {findings.length}
          </span>
        </button>
        <button
          className={`tab ${tab === 'blast' ? 'active' : ''}`}
          type="button"
          role="tab"
          aria-selected={tab === 'blast'}
          onClick={() => setTab('blast')}
        >
          <span className="tab-index">02</span>
          冲击波
          <span className="tab-count" key={`blast-${blast ? blast.score : 'none'}`}>
            {blast ? blast.score : '—'}
          </span>
        </button>
        <button
          className={`tab ${tab === 'contract' ? 'active' : ''}`}
          type="button"
          role="tab"
          aria-selected={tab === 'contract'}
          onClick={() => setTab('contract')}
        >
          <span className="tab-index">03</span>
          契约编译
          <span className="tab-count" key={`checked-${checkedIds.length}`}>
            {checkedIds.length}
          </span>
        </button>
      </div>
      <div className="drawer-body" role="tabpanel">
        {tab === 'defects' && <DefectPanel />}
        {tab === 'blast' && <BlastRadiusPanel />}
        {tab === 'contract' && <ContractPanel />}
      </div>
    </aside>
  );
}
