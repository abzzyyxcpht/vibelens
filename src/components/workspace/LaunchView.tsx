import { useMemo, useState } from 'react';
import { buildReleaseReview, type ReleaseCheckStatus } from '../../core/health/releaseReview';
import { useAppStore } from '../../state/store';
import '../../styles/delivery.css';

const labels: Record<ReleaseCheckStatus, string> = { pass: '通过', risk: '存在风险', unchecked: '待核验' };

export function LaunchView() {
  const snapshot = useAppStore((state) => state.healthSnapshot);
  const findings = useAppStore((state) => state.findings);
  const supply = useAppStore((state) => state.supplyStatus);
  const setView = useAppStore((state) => state.setView);
  const setOverlay = useAppStore((state) => state.setOverlay);
  const [filter, setFilter] = useState<'all' | ReleaseCheckStatus>('all');
  const { checks, counts, verdict } = useMemo(
    () => buildReleaseReview(snapshot, findings, supply),
    [snapshot, findings, supply],
  );
  const visible = filter === 'all' ? checks : checks.filter((item) => item.status === filter);
  return (
    <div className="view-card launch-view">
      <header className="view-head">
        <div>
          <h1>发射台</h1>
          <p>发布前逐项复核已执行的检查与仍待补齐的证据。</p>
        </div>
        <button className="btn" onClick={() => setOverlay('passport')}>
          打开健康护照
        </button>
      </header>
      <div className="release-scroll">
        <section className="release-decision">
          <div>
            <div className="history-caption">发布判断</div>
            <h2>{verdict}</h2>
            <p>
              共 {checks.length} 项检查，{counts.pass} 项通过，{counts.risk} 项存在风险，{counts.unchecked}{' '}
              项待核验。
            </p>
            <div className="delivery-actions">
              <button className="btn primary" onClick={() => setView('repair')}>
                打开修复工作台
              </button>
              <button className="btn" onClick={() => setView('timeline')}>
                审查扫描变化
              </button>
            </div>
          </div>
          <div className="release-reading">
            <span>就绪分</span>
            <b>{snapshot?.readiness ?? '—'}</b>
            <small>/ 100</small>
          </div>
        </section>
        <section className="release-list">
          <div className="release-list-header">
            <h2>发布检查</h2>
            <div className="artifact-switch" role="group" aria-label="筛选发布检查">
              {(['all', 'risk', 'unchecked', 'pass'] as const).map((value) => (
                <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>
                  {value === 'all' ? '全部' : labels[value]}
                </button>
              ))}
            </div>
          </div>
          <ul>
            {visible.map((item) => (
              <li key={item.id}>
                <b>{item.label}</b>
                <span>{item.detail}</span>
                <strong data-state={item.status}>{labels[item.status]}</strong>
              </li>
            ))}
          </ul>
          {!visible.length && <p role="status">当前没有符合此状态的检查项。</p>}
        </section>
      </div>
    </div>
  );
}
