import { useEffect, useMemo, useState } from 'react';
import { diffSnapshots, readHealthHistory } from '../../core/health/snapshot';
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
          <section className="history-sheet" key={selected.join('-')}>
            {comparison ? (
              <Comparison diff={comparison} />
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
