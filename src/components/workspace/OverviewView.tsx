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

function verdictTone(readiness: number | null): string {
  if (readiness === null) return 'waiting';
  if (readiness >= 90) return 'ok';
  if (readiness >= 75) return 'warn';
  return 'danger';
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

  const nextStep =
    blockers > 0
      ? {
          title: `先处理 ${blockers} 个阻断`,
          body: '阻断会限制上线就绪分。勾选后生成最小修改契约，再回到发射台复检。',
          label: '进入风险中心',
          run: () => setView('risks'),
        }
      : warnings > 0
        ? {
            title: `还有 ${warnings} 个警示可收敛`,
            body: '警示不一定阻断上线，但会放大后续改动风险；优先处理安全与部署相关项。',
            label: '查看警示',
            run: () => setView('risks'),
          }
        : readiness !== null && readiness >= 90
          ? {
              title: '执行一次发射台检查',
              body: '当前就绪分已达到阈值；用七项真实检查确认可以上线。',
              label: '打开发射台',
              run: () => setView('launch'),
            }
          : {
              title: '执行一次完整复检',
              body: '重新扫描规则与供应链，建立新的健康快照后再做上线判断。',
              label: '打开发射台',
              run: () => setView('launch'),
            };

  return (
    <div className="overview">
      <header className="page-head">
        <div className="page-head-copy">
          <span className="view-kicker">PROJECT COCKPIT / 01</span>
          <h1>{source?.label ?? '未命名项目'}</h1>
          <p className="page-meta">
            <span className="mono">{formatNumber(files.length)}</span> 文件
            <i aria-hidden="true" />
            <span className="mono">{formatNumber(graph.edges.length)}</span> 依赖边
            <i aria-hidden="true" />
            <span className="mono">{graph.cycleComponentCount}</span> 组循环
            <i aria-hidden="true" />
            最近分析 {formatTime(healthSnapshot?.capturedAt)}
          </p>
        </div>
        <div className="page-actions">
          <button className="btn" type="button" onClick={() => setView('architecture')}>
            打开架构
          </button>
          <button className="btn" type="button" onClick={() => setView('risks')}>
            风险中心
          </button>
          <button className="btn primary" type="button" onClick={() => setView('repair')}>
            修复工作室
            <span className="btn-arrow" aria-hidden="true">
              →
            </span>
          </button>
        </div>
      </header>

      <section
        className="readiness-band"
        title="就绪分为五维加权：安全 30 / 供应链 20 / 部署 22 / 架构 14 / 视觉 14；存在安全或部署阻断时最高 64，供应链阻断时最高 74。"
      >
        <div className={`readiness-dial ${verdictTone(readiness)}`}>
          <span className="view-kicker">READINESS</span>
          <div className="dial-number">
            {readiness === null ? '—' : readiness}
            <small>/100</small>
          </div>
          <span className="dial-verdict">{verdict(readiness)}</span>
          <span className="dial-meta mono">快照 {formatTime(healthSnapshot?.capturedAt)}</span>
        </div>

        <div className="dimension-stack">
          {HEALTH_DIMENSION_ORDER.map((dimension) => {
            const value = healthSnapshot?.dimensions[dimension] ?? 0;
            return (
              <div className="dimension-row" key={dimension}>
                <span className="dimension-name">{HEALTH_DIMENSION_LABEL[dimension]}</span>
                <div className="dimension-track" aria-hidden="true">
                  <i style={{ width: `${healthSnapshot ? value : 0}%` }} />
                </div>
                <b className="mono">{healthSnapshot ? value : '—'}</b>
              </div>
            );
          })}
          <p className="dimension-note mono">加权 · 安全30 · 供应链20 · 部署22 · 架构14 · 视觉14</p>
        </div>

        <div className="risk-matrix">
          <button
            className="risk-cell blocker"
            type="button"
            title="阻断：上线前必须清零；点击查看风险中心"
            onClick={() => setView('risks')}
          >
            <span>阻断 / BLOCKERS</span>
            <strong className="mono">{blockers}</strong>
          </button>
          <button
            className="risk-cell warn"
            type="button"
            title="警示：建议修复，可能影响安全、稳定性或可维护性"
            onClick={() => setView('risks')}
          >
            <span>警示 / WARNINGS</span>
            <strong className="mono">{warnings}</strong>
          </button>
          <button
            className="risk-cell"
            type="button"
            title="循环依赖：改动会沿环回灌，建议先固定契约"
            onClick={() => setView('architecture')}
          >
            <span>循环 / CYCLES</span>
            <strong className="mono">{graph.cycleComponentCount}</strong>
          </button>
          <button
            className="risk-cell"
            type="button"
            title="风险包：供应链核验发现已知漏洞或维护风险的外部依赖"
            onClick={() => setView('risks')}
          >
            <span>风险包 / PACKAGES</span>
            <strong className="mono">{riskyPackages.length}</strong>
          </button>
        </div>
      </section>

      <div className="overview-lower">
        <section className="focus-panel">
          <header className="section-line">
            <span className="view-kicker">FOCUS QUEUE / 优先处理</span>
            <span className="card-meta">{focusFindings.length} 条 · 点击定位</span>
          </header>
          {focusFindings.length === 0 ? (
            <p className="empty-line">当前没有阻断或警示缺陷。</p>
          ) : (
            <ul className="focus-list">
              {focusFindings.map((finding, index) => (
                <li key={finding.id}>
                  <button
                    type="button"
                    className="focus-row"
                    title={`${finding.title}
${finding.file}:${finding.line}`}
                    onClick={() => {
                      focusFinding(finding.id, { keepTab: true });
                      setView('risks');
                    }}
                  >
                    <span className="focus-index mono">{String(index + 1).padStart(2, '0')}</span>
                    <i className={`focus-dot ${finding.severity}`} aria-hidden="true" />
                    <span className="focus-main">
                      <b>{finding.title}</b>
                      <em className="mono">
                        {finding.file}:{finding.line}
                      </em>
                    </span>
                    <span className="focus-rule mono">{finding.ruleId}</span>
                    <span className="focus-arrow" aria-hidden="true">
                      →
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <footer className="focus-foot">
            <span className="mono">供应链 · {supplyLabel}</span>
            <span className="mono">
              {supplyStats ? `${supplyStats.cached} 缓存 / ${supplyStats.network} 网络` : '等待核验'}
            </span>
          </footer>
          <div className="next-step">
            <span className="next-label mono">NEXT</span>
            <div className="next-copy">
              <b>{nextStep.title}</b>
              <span>{nextStep.body}</span>
            </div>
            <button className="btn primary" type="button" onClick={nextStep.run}>
              {nextStep.label}
              <span className="btn-arrow" aria-hidden="true">
                →
              </span>
            </button>
          </div>
        </section>

        <aside className="overview-side">
          <section className="side-panel arch-panel">
            <header className="section-line">
              <span className="view-kicker">ARCHITECTURE</span>
              <button className="text-btn" type="button" onClick={() => setView('architecture')}>
                打开架构
              </button>
            </header>
            <div className="arch-rows">
              {LAYER_ORDER.map((layer) => {
                const stats = graph.layerStats[layer];
                const max = Math.max(1, ...LAYER_ORDER.map((item) => graph.layerStats[item].files));
                return (
                  <button
                    key={layer}
                    className={`arch-row layer-${layer}`}
                    type="button"
                    title={`${LAYER_LABEL[layer]}：${stats.files} 个文件，${stats.edges} 条依赖边`}
                    onClick={() => setView('architecture')}
                  >
                    <span className="arch-name">{LAYER_LABEL[layer]}</span>
                    <span className="arch-bar" aria-hidden="true">
                      <i style={{ width: `${Math.round((stats.files / max) * 100)}%` }} />
                    </span>
                    <b className="mono">{stats.files}</b>
                    <em className="mono">{stats.edges} 边</em>
                  </button>
                );
              })}
            </div>
            <div className="side-meta">
              <span>
                未解析导入 <b className="mono">{graph.unresolved.length}</b>
              </span>
              <span>
                环内文件 <b className="mono">{graph.cycleFileCount}</b>
              </span>
            </div>
          </section>

          <div className="side-pair">
            <section className="side-panel change-panel">
              <header className="section-line">
                <span className="view-kicker">CHANGES</span>
                <button className="text-btn" type="button" onClick={() => setView('timeline')}>
                  时间机器
                </button>
              </header>
              {healthDiff ? (
                <div className="side-stats">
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
                </div>
              ) : (
                <p className="empty-line">尚未建立历史基线。完成两次真实扫描后显示变化。</p>
              )}
            </section>

            <section className="side-panel launch-panel">
              <header className="section-line">
                <span className="view-kicker">LAUNCH</span>
                <button className="text-btn" type="button" onClick={() => setView('launch')}>
                  发射台
                </button>
              </header>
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
        </aside>
      </div>

      {desktop && (
        <section className="sentinel-strip">
          <div className="sentinel-main">
            <span className="view-kicker">LIVE SENTINEL</span>
            <h2>{desktop.watching ? '正在监听本地项目' : '监听已暂停'}</h2>
            <p className="mono">{desktop.root}</p>
          </div>
          <div className="sentinel-meta">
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
