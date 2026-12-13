import { useMemo, useState } from 'react';
import { projectFixImpact } from '../../core/health/projection';
import type { HealthVerdict } from '../../core/types';
import { useAppStore } from '../../state/store';
import { DefectPanel } from '../DefectPanel';
import { RiskDetail } from '../RiskDetail';
import { Icon } from '../icons';

const VERDICT_SHORT: Record<HealthVerdict, string> = {
  pass: '可放行',
  conditional: '有条件放行',
  revise: '需整改',
  block: '仍阻断',
  incomplete: '检查范围未完整',
};

export function RiskCenter() {
  const source = useAppStore((state) => state.source);
  const files = useAppStore((state) => state.files);
  const graph = useAppStore((state) => state.graph);
  const findings = useAppStore((state) => state.findings);
  const dependencies = useAppStore((state) => state.dependencies);
  const supplyStatus = useAppStore((state) => state.supplyStatus);
  const rulePreset = useAppStore((state) => state.rulePreset);
  const checkedIds = useAppStore((state) => state.checkedIds);
  const setChecked = useAppStore((state) => state.setChecked);
  const setView = useAppStore((state) => state.setView);
  const [detail, setDetail] = useState(() => Boolean(useAppStore.getState().selectedFindingId));

  const affected = useMemo(() => new Set(findings.map((finding) => finding.file)).size, [findings]);
  const blockers = useMemo(
    () => findings.filter((finding) => finding.severity === 'blocker' && finding.origin !== 'semantic'),
    [findings],
  );
  const warnings = useMemo(() => findings.filter((finding) => finding.origin !== 'semantic' && finding.severity === 'warning').length, [findings]);
  const uncheckedBlockers = useMemo(() => {
    const checked = new Set(checkedIds);
    return blockers.filter((finding) => !checked.has(finding.id));
  }, [blockers, checkedIds]);

  const projection = useMemo(() => {
    if (checkedIds.length === 0 || files.length === 0) return null;
    return projectFixImpact(
      {
        label: source?.label ?? '未命名项目',
        files,
        graph,
        findings,
        dependencies,
        supplyDegraded: supplyStatus === 'offline',
        preset: rulePreset,
      },
      checkedIds,
    );
  }, [checkedIds, source?.label, files, graph, findings, dependencies, supplyStatus, rulePreset]);

  const delta = projection ? projection.after - projection.before : 0;

  return (
    <div className="view-card risk-center inbox">
      <header className="view-head inbox-head">
        <div>
          <h1>风险中心</h1>
          <p>
            {findings.length} 条发现，分布在 {affected} 个文件
            {blockers.length > 0 || warnings > 0 ? ` · ${blockers.length} 阻断 / ${warnings} 警示` : ''}
          </p>
        </div>
        <div className="inbox-head-actions">
          {uncheckedBlockers.length > 0 && (
            <button
              type="button"
              className="btn"
              onClick={() =>
                setChecked(
                  uncheckedBlockers.map((item) => item.id),
                  true,
                )
              }
            >
              纳入全部阻断（{uncheckedBlockers.length}）
            </button>
          )}
          <button type="button" className="btn primary" onClick={() => setView('repair')}>
            <Icon name="repair" />
            修复工作台{checkedIds.length > 0 ? ' · ' + checkedIds.length : ''}
          </button>
        </div>
      </header>
      {projection && (
        <div className="inbox-projection" role="status" aria-label="修复收益预演">
          <div className="inbox-projection-body">
            <span className="inbox-projection-tag">预演</span>
            <span>
              清除已勾选的 <b className="mono">{projection.checked}</b> 条风险后，预计就绪分{' '}
              <b className="mono">
                {projection.before} → {projection.after}
                {delta > 0 ? ` (+${delta})` : ''}
              </b>
              {projection.blockersCleared > 0 && (
                <>
                  {' · '}消除 <b className="mono">{projection.blockersCleared}</b> 项阻断
                  {projection.remainingBlockers > 0 ? `（剩余 ${projection.remainingBlockers}）` : '（阻断清零）'}
                </>
              )}
              {' · '}预计判定 <b>{VERDICT_SHORT[projection.verdictAfter]}</b>
            </span>
          </div>
          <button type="button" className="text-btn" onClick={() => setView('repair')}>
            进入修复工作台 →
          </button>
        </div>
      )}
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
