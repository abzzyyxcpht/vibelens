import { useEffect, useMemo, useRef, useState } from 'react';
import { diffSnapshots, readHealthHistory } from '../../core/health/snapshot';
import { describeParseCoverage, incompleteParse } from '../../core/health/parseCoverage';
import {
  LAYER_LABEL,
  LAYER_ORDER,
  SEVERITY_LABEL,
  type HealthDiff,
  type HealthSnapshot,
} from '../../core/types';
import { useAppStore } from '../../state/store';
import '../../styles/delivery.css';

function time(iso: string) {
  return new Date(iso).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

function ChangeList({ title, rows }: { title: string; rows: [string, string][] }) {
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState(30);
  if (!rows.length) return null;
  return (
    <details className="review-ledger" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        {title} <b>{rows.length}</b>
      </summary>
      {open && (
        <>
          <ul>
            {rows.slice(0, limit).map(([change, name]) => (
              <li key={change + name}>
                <span>{change}</span>
                <code>{name}</code>
              </li>
            ))}
          </ul>
          {limit < rows.length && (
            <button className="text-btn" onClick={() => setLimit((value) => value + 30)}>
              继续显示 {Math.min(30, rows.length - limit)} 项
            </button>
          )}
        </>
      )}
    </details>
  );
}

function reviewRows(added: string[], removed: string[]): [string, string][] {
  return [
    ...added.map((item): [string, string] => ['新增', item]),
    ...removed.map((item): [string, string] => ['移除', item]),
  ];
}

function shortLabel(iso: string) {
  return new Date(iso).toLocaleString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

/** 纯 SVG 光学演化折线图：标明纵轴 0–100、钴蓝就绪分曲线与阻断标记，点击节点可切换比对。 */
function HealthTrendChart({
  history,
  selected,
  onPick,
}: {
  history: HealthSnapshot[];
  selected: number[];
  onPick: (index: number) => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [viewportWidth, setViewportWidth] = useState(360);
  const hasTrend = history.length >= 2;
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setViewportWidth(element.clientWidth));
    setViewportWidth(element.clientWidth);
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasTrend]);
  if (history.length < 2) return null;
  const visible = history.slice(-12);
  const offset = history.length - visible.length;
  const width = Math.max(viewportWidth, visible.length * 64 + 38);
  const height = 152;
  const padL = 38;
  const padR = 44;
  const padT = 26;
  const padB = 28;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;
  const showBlockerInline = visible.length <= 6;

  const points = visible.map((snap, idx) => {
    const x = visible.length === 1 ? padL + innerW / 2 : padL + (idx / (visible.length - 1)) * innerW;
    const y = padT + ((100 - Math.max(0, Math.min(100, snap.readiness))) / 100) * innerH;
    return { snap, index: offset + idx, x, y };
  });
  const polyline = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const baselineY = (padT + innerH).toFixed(1);
  const areaPath =
    `M ${points[0].x.toFixed(1)} ${baselineY} ` +
    points.map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ') +
    ` L ${points[points.length - 1].x.toFixed(1)} ${baselineY} Z`;

  return (
    <section className="trend-panel" aria-label="健康演化趋势图">
      <div className="trend-head">
        <span>最近 {visible.length} 条快照的就绪分</span>
        <span className="trend-legend">红环表示有阻断。选择两个点对比。</span>
      </div>
      <div ref={frame} className="trend-viewport">
      <svg className="trend-svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="group" aria-label="按扫描顺序排列的就绪分">
        {[100, 50, 0].map((tick) => {
          const y = padT + ((100 - tick) / 100) * innerH;
          return (
            <g key={tick}>
              <line className="trend-grid" x1={padL} y1={y} x2={width - padR} y2={y} />
              <text className="trend-axis" x={padL - 8} y={y + 3.5} textAnchor="end">
                {tick}
              </text>
            </g>
          );
        })}
        <path className="trend-area" d={areaPath} />
        <polyline className="trend-line" fill="none" points={polyline} />
        {points.map((point) => {
          const isPicked = selected.includes(point.index);
          return (
            <g
              key={point.snap.capturedAt + point.index}
              className={`trend-node${isPicked ? ' active' : ''}`}
              role="button"
              tabIndex={0}
              aria-pressed={isPicked}
              aria-label={`${time(point.snap.capturedAt)}，就绪分 ${point.snap.readiness}，阻断 ${point.snap.blockers}`}
              onClick={() => onPick(point.index)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  onPick(point.index);
                }
              }}
            >
              <title>{time(point.snap.capturedAt)} · {point.snap.blockers} 条阻断</title>
              <rect fill="transparent" x={point.x - 24} y={0} width={48} height={height} />
              <circle className="trend-focus-halo" cx={point.x} cy={point.y} r={10} />
              <circle
                className={point.snap.blockers > 0 ? 'trend-dot has-blocker' : 'trend-dot'}
                cx={point.x}
                cy={point.y}
                r={isPicked ? 5.5 : 4}
              />
              <text className="trend-score" x={point.x} y={Math.max(13, point.y - 11)} textAnchor="middle">
                {point.snap.readiness}
                {showBlockerInline && (
                  <tspan className={point.snap.blockers > 0 ? 'trend-b-bad' : 'trend-b-ok'}>
                    {' · '}{point.snap.blockers}阻
                  </tspan>
                )}
              </text>
              <text className="trend-time" x={point.x} y={height - 6} textAnchor="middle">
                {shortLabel(point.snap.capturedAt)}
              </text>
            </g>
          );
        })}
      </svg>
      </div>
    </section>
  );
}

function Comparison({ diff }: { diff: HealthDiff }) {
  const { current, previous } = diff;
  const severityRows = diff.severityChanges?.map(({ id, before, after }): [string, string] => [
    SEVERITY_LABEL[before] + ' → ' + SEVERITY_LABEL[after],
    id,
  ]);
  return (
    <>
      <div className="history-caption">变化审查</div>
      <h2>
        {previous.readiness}
        <span className="score-arrow"> → </span>
        {current.readiness}
        <small>就绪分</small>
      </h2>
      <p>
        {time(previous.capturedAt)} 至 {time(current.capturedAt)}
      </p>
      {(!previous.parseCoverage || !current.parseCoverage || incompleteParse(previous.parseCoverage, previous.files) || incompleteParse(current.parseCoverage, current.files)) &&
        <p className="delivery-advisory">基线：{describeParseCoverage(previous.parseCoverage, previous.files)}。所选快照：{describeParseCoverage(current.parseCoverage, current.files)}。</p>}
      {previous.preset !== current.preset && (
        <p className="delivery-advisory">两次扫描的规则集不同，风险增减可能来自检查范围变化。</p>
      )}
      <dl className="review-dimensions">
        {(
          [
            ['阻断风险', previous.blockers, current.blockers],
            ['警示', previous.warnings, current.warnings],
            ['项目文件', previous.files, current.files],
            ['循环依赖组', previous.cycles, current.cycles],
          ] as const
        ).map(([name, a, b]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>
              {a} → {b}
            </dd>
          </div>
        ))}
      </dl>
      {diff.detailAvailable ? (
        <>
          <p>
            本次记录新增 {diff.newFindingIds.length} 条风险、移除 {diff.resolvedFindingIds.length}{' '}
            条，依赖新增 {diff.addedEdges.length} 条、移除 {diff.removedEdges.length} 条。
          </p>
          <ChangeList title="风险记录" rows={reviewRows(diff.newFindingIds, diff.resolvedFindingIds)} />
          {severityRows ? (
            severityRows.length ? (
              <ChangeList title="风险等级变化" rows={severityRows} />
            ) : (
              <p>同一风险记录的等级保持不变。</p>
            )
          ) : (
            <p>所选旧快照未记录逐项风险等级。</p>
          )}
          <ChangeList title="文件变化" rows={reviewRows(diff.addedFiles, diff.removedFiles)} />
          <ChangeList title="依赖变化" rows={reviewRows(diff.addedEdges, diff.removedEdges)} />
          {previous.layerFiles && current.layerFiles && (
            <ChangeList
              title="四层文件分布"
              rows={LAYER_ORDER.map((layer) => [
                LAYER_LABEL[layer],
                previous.layerFiles![layer] + ' → ' + current.layerFiles![layer],
              ])}
            />
          )}
        </>
      ) : (
        <p>旧快照仅保存了汇总指标，文件、依赖和逐项风险明细不可比较。</p>
      )}
      <ChangeList title="风险包变化" rows={reviewRows(diff.addedPackages, diff.removedPackages)} />
    </>
  );
}

export function TimelineView() {
  const snapshot = useAppStore((state) => state.healthSnapshot);
  const setView = useAppStore((state) => state.setView);
  const [history, setHistory] = useState<HealthSnapshot[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let alive = true;
    if (!snapshot) {
      setHistory([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setFailed(false);
    void readHealthHistory(snapshot.key, 30, {
      projectId: snapshot.projectId,
      aliases: snapshot.historyAliases,
    })
      .then((list) => {
        if (!alive) return;
        setHistory(list);
        setSelected(list.length > 1 ? [list.length - 2, list.length - 1] : list.length ? [0] : []);
      })
      .catch(() => {
        if (alive) setFailed(true);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [snapshot, retry]);
  const comparison = useMemo(() => {
    if (selected.length !== 2) return null;
    const [a, b] = [...selected].sort((x, y) => x - y);
    return diffSnapshots(history[a], history[b]);
  }, [history, selected]);
  const baseline = history[selected[0]];
  function pick(index: number) {
    setSelected((value) =>
      value.includes(index) ? value.filter((item) => item !== index) : [...value, index].slice(-2),
    );
  }
  return (
    <div className="view-card timeline-view">
      <header className="view-head">
        <div>
          <h1>时间机器</h1>
          <p>对照两次扫描，审查代码结构与风险记录的变化。</p>
        </div>
        <button className="btn" onClick={() => setView('launch')}>
          查看发布检查 →
        </button>
      </header>
      {failed ? (
        <div className="view-empty">
          <h2>快照读取失败</h2>
          <button className="btn" onClick={() => setRetry((value) => value + 1)}>
            重新读取
          </button>
        </div>
      ) : loading || !snapshot || !history.length ? (
        <div className="view-empty" role="status">
          <h2>{loading ? '正在读取本地快照…' : '等待第一条扫描记录'}</h2>
          <p>完成扫描后，变化会保存在此浏览器。</p>
        </div>
      ) : (
        <div className="history-workspace">
          <aside className="history-track">
            <div className="history-track-head">
              <h2>扫描记录</h2>
              <span>{history.length} 条</span>
            </div>
            <ol>
              {history
                .map((item, index) => (
                  <li key={item.capturedAt + index}>
                    <button
                      className="history-entry"
                      data-current={index === history.length - 1}
                      type="button"
                      aria-pressed={selected.includes(index)}
                      onClick={() => pick(index)}
                    >
                      <span className="history-track-mark" />
                      <span>
                        <b>{time(item.capturedAt)}</b>
                        <small>
                          {item.files} 文件 · {item.blockers} 阻断
                        </small>
                      </span>
                      <strong>{item.readiness}</strong>
                    </button>
                  </li>
                ))
                .reverse()}
            </ol>
          </aside>
          <section className="history-sheet">
            <HealthTrendChart history={history} selected={selected} onPick={pick} />
            {comparison ? (
              <Comparison key={selected.join('-')} diff={comparison} />
            ) : baseline ? (
              <>
                <div className="history-caption">基线快照</div>
                <h2>
                  {baseline.readiness}
                  <small>就绪分</small>
                </h2>
                <p>
                  {history.length === 1
                    ? '已保存首次扫描。修复后重新接入同一项目，分析结果变化时会记录下一份快照。'
                    : '再选择一条扫描记录，即可查看两个版本之间的差异。'}
                </p>
                {(!baseline.parseCoverage || incompleteParse(baseline.parseCoverage, baseline.files)) && <p>{describeParseCoverage(baseline.parseCoverage, baseline.files)}。</p>}
                <dl className="review-dimensions">
                  {(
                    [
                      ['阻断风险', baseline.blockers],
                      ['警示', baseline.warnings],
                      ['项目文件', baseline.files],
                      ['循环依赖组', baseline.cycles],
                    ] as const
                  ).map(([name, count]) => (
                    <div key={name}>
                      <dt>{name}</dt>
                      <dd>{count}</dd>
                    </div>
                  ))}
                </dl>
                <button className="btn" onClick={() => setView('repair')}>
                  打开修复工作台 →
                </button>
              </>
            ) : (
              <p>选择快照以查看记录。</p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
