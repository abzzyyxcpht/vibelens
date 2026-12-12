import { useMemo, useState } from 'react';
import { buildReleaseReview, type ReleaseCheckStatus } from '../../core/health/releaseReview';
import { incompleteParse } from '../../core/health/parseCoverage';
import type { FindingCategory } from '../../core/types';
import { useAppStore } from '../../state/store';
import '../../styles/delivery.css';

const labels: Record<ReleaseCheckStatus, string> = { pass: '通过', risk: '存在风险', unchecked: '待核验' };

const CATEGORY_FOR_CHECK: Partial<Record<string, FindingCategory>> = {
  supply: 'dependency',
  deploy: 'deploy',
  visual: 'visual',
  functional: 'hollow',
};

export function LaunchView() {
  const snapshot = useAppStore((state) => state.healthSnapshot);
  const findings = useAppStore((state) => state.findings);
  const supply = useAppStore((state) => state.supplyStatus);
  const rulePreset = useAppStore((state) => state.rulePreset);
  const setView = useAppStore((state) => state.setView);
  const setOverlay = useAppStore((state) => state.setOverlay);
  const setCategoryFilter = useAppStore((state) => state.setCategoryFilter);
  const setSeverityFilter = useAppStore((state) => state.setSeverityFilter);
  const focusFinding = useAppStore((state) => state.focusFinding);
  const scanSupply = useAppStore((state) => state.scanSupply);
  const setRulePreset = useAppStore((state) => state.setRulePreset);
  const [filter, setFilter] = useState<'all' | ReleaseCheckStatus>('all');

  const { checks, counts, verdict } = useMemo(
    () => buildReleaseReview(snapshot, findings, supply),
    [snapshot, findings, supply],
  );
  const visible = filter === 'all' ? checks : checks.filter((item) => item.status === filter);

  const openRiskCheck = (checkId: string) => {
    if (checkId === 'architecture') {
      setView('architecture');
      return;
    }
    setSeverityFilter('all');
    const category = CATEGORY_FOR_CHECK[checkId];
    if (category) {
      setCategoryFilter(category);
      const first = findings.find((item) => item.category === category);
      if (first) focusFinding(first.id, { keepTab: true });
    } else {
      setCategoryFilter('all');
      const firstSecurity = findings.find((item) => ['secret', 'permission', 'xss'].includes(item.category));
      if (firstSecurity) focusFinding(firstSecurity.id, { keepTab: true });
    }
    setView('risks');
  };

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
            <span>{snapshot && incompleteParse(snapshot.parseCoverage, snapshot.files) ? '已检查范围分' : '就绪分'}</span>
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
            {visible.map((item) => {
              const canRecheckSupply = item.id === 'supply' && item.status === 'unchecked' && supply !== 'loading';
              const canSwitchFull =
                item.status === 'unchecked' && item.id !== 'mobile' && item.id !== 'supply' && rulePreset !== 'full';
              return (
                <li key={item.id}>
                  <b>{item.label}</b>
                  <span>{item.detail}</span>
                  <div className="release-item-tail">
                    <strong data-state={item.status}>{labels[item.status]}</strong>
                    {item.status === 'risk' && (
                      <button className="text-btn" type="button" onClick={() => openRiskCheck(item.id)}>
                        去处理 →
                      </button>
                    )}
                    {canRecheckSupply && (
                      <button className="text-btn" type="button" onClick={() => void scanSupply()}>
                        重新核验
                      </button>
                    )}
                    {canSwitchFull && (
                      <button className="text-btn" type="button" onClick={() => setRulePreset('full')}>
                        切至全栈规则
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          {!visible.length && <p role="status">当前没有符合此状态的检查项。</p>}
        </section>
      </div>
    </div>
  );
}
