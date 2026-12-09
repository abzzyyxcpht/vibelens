import { useEffect, useMemo, useState } from 'react';
import { readHealthHistory, diffSnapshots } from '../../core/health/snapshot';
import type { HealthSnapshot } from '../../core/types';
import { useAppStore } from '../../state/store';

function formatTime(iso?: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function TimelineView() {
  const snapshot = useAppStore((state) => state.healthSnapshot);
  const [history, setHistory] = useState<HealthSnapshot[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let alive = true;
    if (!snapshot) {
      setHistory([]);
      return;
    }
    setLoading(true);
    void readHealthHistory(snapshot.key, 30)
      .then((list) => {
        if (alive) setHistory(list);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [snapshot?.key, snapshot?.capturedAt]);

  const ordered = useMemo(() => [...history].sort((a, b) => a.capturedAt.localeCompare(b.capturedAt)), [history]);
  const reversed = useMemo(() => [...ordered].reverse(), [ordered]);
  const comparison = useMemo(() => {
    if (selected.length !== 2) return null;
    const picked = selected
      .map((capturedAt) => ordered.find((item) => item.capturedAt === capturedAt))
      .filter((item): item is HealthSnapshot => Boolean(item))
      .sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
    if (picked.length !== 2) return null;
    return diffSnapshots(picked[0], picked[1]);
  }, [ordered, selected]);

  const toggle = (capturedAt: string) => {
    setSelected((current) => {
      if (current.includes(capturedAt)) return current.filter((item) => item !== capturedAt);
      const next = [...current, capturedAt];
      return next.slice(-2);
    });
  };

  return (
    <div className="view-card timeline-view">
      <header className="view-head">
        <div>
          <span className="view-kicker">PROJECT TIMELINE</span>
          <h1>时间机器</h1>
          <p>每次真实扫描写入一条健康快照；选择两条快照对比健康、风险与架构变化。</p>
        </div>
        <div className="view-actions">
          <span className="view-count">{history.length} 条真实快照</span>
        </div>
      </header>

      {!snapshot ? (
        <div className="view-empty">
          <h2>尚未建立历史基线</h2>
          <p>接入项目并完成扫描后，时间机器会记录第一条真实快照。</p>
        </div>
      ) : loading ? (
        <div className="view-empty">
          <h2>读取历史快照…</h2>
        </div>
      ) : history.length === 0 ? (
        <div className="view-empty">
          <h2>还没有历史记录</h2>
          <p>完成第二次真实扫描后，这里会出现可对比的快照。</p>
        </div>
      ) : (
        <div className="timeline-layout">
          <ol className="timeline-list">
            {reversed.map((item) => (
              <li key={item.capturedAt}>
                <button
                  className={`timeline-entry${selected.includes(item.capturedAt) ? ' selected' : ''}`}
                  type="button"
                  onClick={() => toggle(item.capturedAt)}
                >
                  <span className="timeline-dot" aria-hidden="true" />
                  <span className="timeline-main">
                    <b>{formatTime(item.capturedAt)}</b>
                    <em className="mono">
                      {item.files} 文件 · {item.cycles} 循环 · {item.packages} 包
                    </em>
                  </span>
                  <span className="timeline-score mono">{item.readiness}</span>
                  <span className="timeline-risk">
                    <i className="danger" /> {item.blockers}
                    <i className="warn" /> {item.warnings}
                  </span>
                </button>
              </li>
            ))}
          </ol>

          <section className="timeline-compare">
            <span className="view-kicker">COMPARE</span>
            {comparison ? (
              <>
                <div className="compare-grid">
                  <div>
                    <span>就绪分</span>
                    <strong className={`mono ${comparison.readinessDelta >= 0 ? 'ok' : 'danger'}`}>
                      {comparison.readinessDelta >= 0 ? '+' : ''}
                      {comparison.readinessDelta}
                    </strong>
                  </div>
                  <div>
                    <span>清除阻断</span>
                    <strong className="mono ok">{comparison.clearedBlockers}</strong>
                  </div>
                  <div>
                    <span>新增阻断</span>
                    <strong className="mono danger">{comparison.newBlockers}</strong>
                  </div>
                  <div>
                    <span>警示减少</span>
                    <strong className="mono ok">{comparison.clearedWarnings}</strong>
                  </div>
                  <div>
                    <span>文件变化</span>
                    <strong className="mono">
                      {comparison.current.files - comparison.previous.files >= 0 ? '+' : ''}
                      {comparison.current.files - comparison.previous.files}
                    </strong>
                  </div>
                  <div>
                    <span>循环变化</span>
                    <strong className="mono">
                      {comparison.current.cycles - comparison.previous.cycles >= 0 ? '+' : ''}
                      {comparison.current.cycles - comparison.previous.cycles}
                    </strong>
                  </div>
                </div>
                <div className="compare-packages">
                  <span>移除风险包</span>
                  <p className="mono">{comparison.removedPackages.join(', ') || '—'}</p>
                  <span>新增风险包</span>
                  <p className="mono">{comparison.addedPackages.join(', ') || '—'}</p>
                </div>
              </>
            ) : (
              <p className="empty-line">选择两条快照查看真实差异。未选择时不做任何推断。</p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
