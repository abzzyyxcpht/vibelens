import { useAppStore } from '../state/store';
import { describeParseCoverage, incompleteParse } from '../core/health/parseCoverage';
import { OverlayShell } from './OverlayShell';
import { diffSnapshots } from '../core/health/snapshot';

interface Row {
  label: string;
  before: number;
  after: number;
  better?: 'up' | 'down';
}

function deltaText(value: number): string {
  if (value === 0) return '持平';
  return value > 0 ? `+${value}` : `${value}`;
}

export function HealthOverlay() {
  const savedDiff = useAppStore((state) => state.healthDiff);
  const baseline = useAppStore((state) => state.healthBaseline);
  const current = useAppStore((state) => state.healthSnapshot);
  const setOverlay = useAppStore((state) => state.setOverlay);
  const close = () => setOverlay('none');

  const before = savedDiff?.previous ?? baseline;
  const after = savedDiff?.current ?? current;

  if (!before || !after) {
    return (
      <OverlayShell
        title="复检前后对照"
        caption="再次接入修复后的项目即可比较扫描结果。"
        onClose={close}
      >
        <p className="vl-empty">
          暂无历史基线。保持相同文件路径结构，修复代码后重新拖入项目，即可自动对比阻断项、风险依赖与就绪分。
        </p>
      </OverlayShell>
    );
  }

  const diff = savedDiff ?? diffSnapshots(before, after);
  const rows: Row[] = [
    { label: '综合就绪分', before: before.readiness, after: after.readiness, better: 'up' },
    { label: '阻断缺陷', before: before.blockers, after: after.blockers, better: 'down' },
    { label: '警示缺陷', before: before.warnings, after: after.warnings, better: 'down' },
    { label: '风险依赖包', before: before.riskyPackages.length, after: after.riskyPackages.length, better: 'down' },
    { label: '循环组件', before: before.cycles, after: after.cycles, better: 'down' },
    { label: '文件数', before: before.files, after: after.files },
    { label: '代码行数', before: before.loc, after: after.loc },
  ];

  return (
    <OverlayShell
      title="复检前后对照"
      caption={`基线 ${new Date(before.capturedAt).toLocaleString('zh-CN')} · 当前 ${new Date(after.capturedAt).toLocaleString('zh-CN')}`}
      onClose={close}
    >
      <div className="vl-diff-head">
        <div className={`vl-big-score ${diff && diff.improved ? 'good' : ''}`}>
          <span className="mono">{after.readiness}</span>
          <span className="vl-score-caption">当前就绪分</span>
        </div>
        <div className="vl-diff-summary">
          <span>就绪分 {diff ? deltaText(diff.readinessDelta) : '—'}</span>
          <span>阻断净减少 {diff.clearedBlockers}</span>
          <span>移除风险包 {diff ? diff.removedPackages.length : 0}</span>
        </div>
      </div>
      {incompleteParse(after.parseCoverage, after.files) && <p className="delivery-advisory">
        {describeParseCoverage(after.parseCoverage, after.files)}。风险数变化仅反映本次记录，修复效果仍待复核。
      </p>}

      <table className="vl-diff-table">
        <thead>
          <tr>
            <th>指标</th>
            <th>修复前</th>
            <th>修复后</th>
            <th>变化</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const delta = row.after - row.before;
            const improved = row.better === 'down' ? delta < 0 : delta > 0;
            return (
              <tr key={row.label}>
                <td>{row.label}</td>
                <td className="mono">{row.before}</td>
                <td className="mono">{row.after}</td>
                <td className={`mono ${!row.better || !delta ? '' : improved ? 'good' : 'bad'}`}>{deltaText(delta)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <div className="vl-diff-packages">
        <div>
          <h3>已移除的风险依赖</h3>
          {diff && diff.removedPackages.length > 0 ? (
            <ul>
              {diff.removedPackages.map((name) => (
                <li key={name} className="mono">
                  {name}
                </li>
              ))}
            </ul>
          ) : (
            <p className="vl-muted">本次复检没有移除风险依赖。</p>
          )}
        </div>
        <div>
          <h3>新增的风险依赖</h3>
          {diff && diff.addedPackages.length > 0 ? (
            <ul>
              {diff.addedPackages.map((name) => (
                <li key={name} className="mono">
                  {name}
                </li>
              ))}
            </ul>
          ) : (
            <p className="vl-muted">没有新增风险依赖。</p>
          )}
        </div>
      </div>

      {diff?.detailAvailable && (
        <div className="vl-diff-packages">
          <div>
            <h3>已消除的风险</h3>
            {diff.resolvedFindingIds.length > 0 ? (
              <ul>{diff.resolvedFindingIds.map((id) => <li key={id} className="mono">{id}</li>)}</ul>
            ) : <p className="vl-muted">本次没有风险消失。</p>}
          </div>
          <div>
            <h3>新增或证据变化的风险</h3>
            {diff.newFindingIds.length > 0 ? (
              <ul>{diff.newFindingIds.map((id) => <li key={id} className="mono">{id}</li>)}</ul>
            ) : <p className="vl-muted">本次没有新增风险。</p>}
          </div>
        </div>
      )}
    </OverlayShell>
  );
}
