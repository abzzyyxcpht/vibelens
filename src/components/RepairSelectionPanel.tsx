import { useMemo } from 'react';
import { SEVERITY_LABEL } from '../core/types';
import { useAppStore } from '../state/store';

export function RepairSelectionPanel() {
  const findings = useAppStore((state) => state.findings);
  const checked = useAppStore((state) => state.checkedIds);
  const session = useAppStore((state) => state.repairSession);
  const stale = useAppStore((state) => state.contractStale);
  const setChecked = useAppStore((state) => state.setChecked);
  const focusFinding = useAppStore((state) => state.focusFinding);
  const setOverlay = useAppStore((state) => state.setOverlay);
  const setView = useAppStore((state) => state.setView);
  const selected = useMemo(() => {
    if (session && !stale) return session.baselineFindings;
    const ids = new Set(checked);
    return findings.filter((item) => ids.has(item.id));
  }, [checked, findings, session, stale]);
  const live = useMemo(() => new Map(findings.map((item) => [item.id, item])), [findings]);
  const verification = stale ? null : session?.verification;
  const picking = !selected.length;
  const rows = picking ? findings.slice(0, 4) : selected;
  return (
    <section className="repair-queue">
      <div className="delivery-section-title">
        <h2>{picking ? '待选风险' : '修复目标'}</h2>
        <button className="text-btn" onClick={() => setView('risks')}>
          {picking ? '全部风险' : '调整选择'} →
        </button>
      </div>
      {!rows.length && <p>当前扫描未发现风险，无需生成修复契约。</p>}
      <ul>
        {rows.map((item) => {
          const moved = verification?.moved.find((match) => match.beforeId === item.id);
          const current = live.get(moved?.afterId ?? item.id);
          const resolved = verification?.resolvedIds.includes(item.id);
          const status = moved
            ? '位置已移动'
            : verification?.pendingEvidenceIds?.includes(item.id)
              ? '待补证据'
              : resolved
                ? '复扫未命中'
                : verification?.remainingIds.includes(item.id)
                  ? '仍存在'
                  : '';
          return (
            <li key={item.id}>
              <div className="repair-target-head">
                <span className={'severity-text ' + item.severity}>
                  {item.origin === 'semantic' ? 'AI 建议 · 待复核' : SEVERITY_LABEL[item.severity]}
                </span>
                <span className="mono">{item.ruleId}</span>
                {status && <span>{status}</span>}
              </div>
              <strong>{item.title}</strong>
              <button
                className="repair-source-link"
                title={item.file}
                disabled={!current}
                onClick={() => {
                  if (current) {
                    focusFinding(current.id, { keepTab: true });
                    setOverlay('source');
                  }
                }}
              >
                {item.file}:{current?.line ?? item.line}
              </button>
              {picking ? (
                <button className="text-btn" onClick={() => setChecked([item.id], true)}>
                  加入契约
                </button>
              ) : (
                checked.includes(item.id) && (
                  <button className="text-btn" onClick={() => setChecked([item.id], false)}>
                    移出选择
                  </button>
                )
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
