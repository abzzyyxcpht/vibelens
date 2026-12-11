import { useState } from 'react';
import { useAppStore } from '../../state/store';
import { DefectPanel } from '../DefectPanel';
import { RiskDetail } from '../RiskDetail';
import { Icon } from '../icons';

export function RiskCenter() {
  const findings = useAppStore((state) => state.findings);
  const checkedIds = useAppStore((state) => state.checkedIds);
  const setView = useAppStore((state) => state.setView);
  const [detail, setDetail] = useState(() => Boolean(useAppStore.getState().selectedFindingId));
  const affected = new Set(findings.map((finding) => finding.file)).size;
  return (
    <div className="view-card risk-center inbox">
      <header className="view-head inbox-head">
        <div>
          <h1>风险中心</h1>
          <p>
            {findings.length} 条发现，分布在 {affected} 个文件
          </p>
        </div>
        <button type="button" className="btn primary" onClick={() => setView('repair')}>
          <Icon name="repair" />
          修复工作台{checkedIds.length > 0 ? ' · ' + checkedIds.length : ''}
        </button>
      </header>
      <div className="inbox-mobile-nav">
        <button type="button" aria-pressed={!detail} onClick={() => setDetail(false)}>
          处理队列
        </button>
        <button type="button" aria-pressed={detail} onClick={() => setDetail(true)}>
          风险详情
        </button>
      </div>
      <div className={'view-body risk-workspace inbox-layout' + (detail ? ' show-detail' : '')}>
        <div className="risk-master">
          <DefectPanel workspace onInspect={() => setDetail(true)} />
        </div>
        <RiskDetail />
      </div>
    </div>
  );
}
