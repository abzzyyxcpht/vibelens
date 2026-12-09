import { HEALTH_DIMENSION_LABEL, HEALTH_DIMENSION_ORDER } from '../../core/health/metrics';
import { LAYER_LABEL, LAYER_ORDER } from '../../core/types';
import { formatNumber } from '../../core/utils/hash';
import { useAppStore } from '../../state/store';

function formatTime(iso?: string | null): string {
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

function verdict(readiness: number | null): string {
  if (readiness === null) return '等待健康快照';
  if (readiness >= 90) return '可以上线';
  if (readiness >= 75) return '建议修复后上线';
  if (readiness >= 60) return '存在明显风险';
  return '不建议上线';
}

export function OverviewView() {
  const source = useAppStore((state) => state.source);
  const files = useAppStore((state) => state.files);
  const graph = useAppStore((state) => state.graph);
  const findings = useAppStore((state) => state.findings);
  const healthSnapshot = useAppStore((state) => state.healthSnapshot);
  const healthDiff = useAppStore((state) => state.healthDiff);
  const supplyStats = useAppStore((state) => state.supplyStats);
  const supplyStatus = useAppStore((state) => state.supplyStatus);
  const desktop = useAppStore((state) => state.desktop);
  const setView = useAppStore((state) => state.setView);
  const focusFinding = useAppStore((state) => state.focusFinding);
  const setWatching = useAppStore((state) => state.setWatching);
  const refreshDesktopProject = useAppStore((state) => state.refreshDesktopProject);

  const readiness = healthSnapshot?.readiness ?? null;
  const blockers = healthSnapshot?.blockers ?? findings.filter((item) => item.severity === 'blocker').length;
  const warnings = healthSnapshot?.warnings ?? findings.filter((item) => item.severity === 'warning').length;
  const focusFindings = findings.filter((item) => item.severity !== 'missing').slice(0, 4);
  const riskyPackages = healthSnapshot?.riskyPackages ?? [];
  const supplyLabel =
    supplyStatus === 'ready'
      ? `已核验 ${supplyStats?.network ?? 0}`
      : supplyStatus === 'loading'
        ? '核验中'
        : supplyStatus === 'offline'
          ? '离线兜底'
          : '待核验';

  return (
    <div className="overview">
      <header className="overview-head">
        <div>
          <span className="view-kicker">PROJECT COCKPIT</span>
          <h1>{source?.label ?? '未命名项目'}</h1>
          <p>
            {formatNumber(files.length)} 文件 · {formatNumber(graph.edges.length)} 依赖边 ·{' '}
            {graph.cycleComponentCount} 组循环 · 最近分析 {formatTime(healthSnapshot?.capturedAt)}
          </p>
        </div>
        <div className="view-actions">
          <button className="btn" type="button" onClick={() => setView('architecture')}>
            打开架构
          </button>
          <button className="btn" type="button" onClick={() => setView('risks')}>
            风险中心
          </button>
          <button className="btn primary" type="button" onClick={() => setView('repair')}>
            修复工作室
          </button>
        </div>
      </header>

      <div className="overview-grid">
        <section className="cockpit-card readiness-card">
          <div className="card-head">
            <span className="view-kicker">READINESS</span>
            <span className="cockpit-verdict">{verdict(readiness)}</span>
          </div>
          <div className="readiness-value">
            {readiness === null ? '—' : readiness}
            <span>/100</span>
          </div>
          <div className="dimension-list">
            {HEALTH_DIMENSION_ORDER.map((dimension) => {
              const value = healthSnapshot?.dimensions[dimension] ?? 0;
              return (
                <div className="dimension-row" key={dimension}>
                  <span>{HEALTH_DIMENSION_LABEL[dimension]}</span>
                  <div className="dimension-track">
                    <i style={{ width: `${value}%` }} />
                  </div>
                  <b className="mono">{healthSnapshot ? value : '—'}</b>
                </div>
              );
            })}
          </div>
        </section>

        <section className="cockpit-card counts-card">
          <div className="card-head">
            <span className="view-kicker">RISK SNAPSHOT</span>
            <button className="text-btn" type="button" onClick={() => setView('risks')}>
              全部风险
            </button>
          </div>
          <div className="count-grid">
            <div>
              <span>阻断</span>
              <strong className="mono danger">{blockers}</strong>
            </div>
            <div>
              <span>警示</span>
              <strong className="mono warn">{warnings}</strong>
            </div>
            <div>
              <span>循环</span>
              <strong className="mono">{graph.cycleComponentCount}</strong>
            </div>
            <div>
              <span>风险包</span>
              <strong className="mono">{riskyPackages.length}</strong>
            </div>
          </div>
          <div className="supply-line">
            <span>供应链</span>
            <b>{supplyLabel}</b>
            <span>{supplyStats ? `${supplyStats.cached} 缓存 / ${supplyStats.network} 网络` : '—'}</span>
          </div>
        </section>

        <section className="cockpit-card focus-card">
          <div className="card-head">
            <span className="view-kicker">FOCUS</span>
            <span className="card-meta">{focusFindings.length} 条优先处理</span>
          </div>
          {focusFindings.length === 0 ? (
            <p className="empty-line">当前没有阻断或警示缺陷。</p>
          ) : (
            <ul className="focus-list">
              {focusFindings.map((finding) => (
                <li key={finding.id}>
                  <button
                    type="button"
                    onClick={() => {
                      focusFinding(finding.id, { keepTab: true });
                      setView('risks');
                    }}
                  >
                    <i className={`focus-dot ${finding.severity}`} aria-hidden="true" />
                    <span className="focus-main">
                      <b>{finding.title}</b>
                      <em className="mono">
                        {finding.file}:{finding.line}
                      </em>
                    </span>
                    <span className="focus-rule mono">{finding.ruleId}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="cockpit-card architecture-card">
          <div className="card-head">
            <span className="view-kicker">ARCHITECTURE</span>
            <button className="text-btn" type="button" onClick={() => setView('architecture')}>
              打开架构
            </button>
          </div>
          <div className="layer-grid">
            {LAYER_ORDER.map((layer) => (
              <div key={layer}>
                <span>{LAYER_LABEL[layer]}</span>
                <strong className="mono">{graph.layerStats[layer].files}</strong>
                <em className="mono">{graph.layerStats[layer].edges} 边</em>
              </div>
            ))}
          </div>
          <div className="metric-line">
            <span>未解析导入</span>
            <b className="mono">{graph.unresolved.length}</b>
            <span>环内文件</span>
            <b className="mono">{graph.cycleFileCount}</b>
          </div>
        </section>

        <section className="cockpit-card changes-card">
          <div className="card-head">
            <span className="view-kicker">CHANGES</span>
            <button className="text-btn" type="button" onClick={() => setView('timeline')}>
              时间机器
            </button>
          </div>
          {healthDiff ? (
            <div className="diff-grid">
              <div>
                <span>就绪分</span>
                <strong className={`mono ${healthDiff.readinessDelta >= 0 ? 'ok' : 'danger'}`}>
                  {healthDiff.readinessDelta >= 0 ? '+' : ''}
                  {healthDiff.readinessDelta}
                </strong>
              </div>
              <div>
                <span>清除阻断</span>
                <strong className="mono ok">{healthDiff.clearedBlockers}</strong>
              </div>
              <div>
                <span>新增阻断</span>
                <strong className="mono danger">{healthDiff.newBlockers}</strong>
              </div>
              <div>
                <span>移除风险包</span>
                <strong className="mono">{healthDiff.removedPackages.length}</strong>
              </div>
            </div>
          ) : (
            <p className="empty-line">尚未建立历史基线。完成两次真实扫描后，这里会显示变化。</p>
          )}
        </section>

        <section className="cockpit-card launch-card">
          <div className="card-head">
            <span className="view-kicker">LAUNCH</span>
            <button className="text-btn" type="button" onClick={() => setView('launch')}>
              发射台
            </button>
          </div>
          <p className="launch-copy">
            {readiness === null
              ? '健康快照生成后给出上线建议。'
              : readiness >= 90
                ? '当前就绪分达到上线阈值，仍建议执行一次发射台检查。'
                : '当前存在未清风险，建议先生成修复契约再执行发射台检查。'}
          </p>
          <div className="launch-meta">
            <span>阻断</span>
            <b className="mono">{blockers}</b>
            <span>循环</span>
            <b className="mono">{graph.cycleComponentCount}</b>
            <span>供应链</span>
            <b>{supplyLabel}</b>
          </div>
        </section>
      </div>

      {desktop && (
        <section className="cockpit-card watch-strip">
          <div>
            <span className="view-kicker">LIVE SENTINEL</span>
            <h2>{desktop.watching ? '正在监听本地项目' : '监听已暂停'}</h2>
            <p className="mono">{desktop.root}</p>
          </div>
          <div className="watch-meta">
            <span>最近事件 {formatTime(desktop.lastEventAt)}</span>
            <span>{desktop.lastChanges.slice(0, 3).join(' · ') || '等待文件变化'}</span>
          </div>
          <div className="view-actions">
            <button className="btn" type="button" onClick={() => void setWatching(!desktop.watching)}>
              {desktop.watching ? '暂停监听' : '恢复监听'}
            </button>
            <button className="btn" type="button" onClick={() => void refreshDesktopProject()}>
              完整复检
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
