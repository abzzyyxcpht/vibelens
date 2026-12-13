import { useMemo, useState } from 'react';
import { prioritizeFinding } from '../core/audit/priority';
import { buildFixPreview } from '../core/compiler/fixPreview';
import { downloadBlob } from '../core/ingest/download';
import { safeFileName } from '../lib/export';
import { notify } from '../state/toast';
import { buildImpactChain } from '../core/graph/impact';
import { LAYER_LABEL } from '../core/types';
import type { Finding } from '../core/types';
import { useAppStore } from '../state/store';
import { CodeSnippet } from './CodeSnippet';
import { Icon } from './icons';
import { CopyButton } from './CopyButton';
import { ImpactChain } from './ImpactChain';
import { RiskClusters } from './RiskClusters';
import { SeverityChip } from './SeverityChip';

/**
 * 未选中风险时的审计总览：把「空面板」变成可读的风险分布与下一步建议。
 * 所有数字均来自当前真实扫描结果。
 */
function RiskSummary({ findings, onPick }: { findings: Finding[]; onPick: (id: string) => void }) {
  const counts = useMemo(() => {
    const next = { blocker: 0, warning: 0, missing: 0 };
    for (const item of findings) if (item.origin !== 'semantic') next[item.severity] += 1;
    return next;
  }, [findings]);
  const topRules = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of findings) if (item.origin !== 'semantic') map.set(item.ruleId, (map.get(item.ruleId) ?? 0) + 1);
    return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  }, [findings]);
  const aiCount = findings.filter((item) => item.origin === 'semantic').length;
  const trueBlockers = findings.filter(
    (item) => item.origin !== 'semantic' && item.severity === 'blocker',
  ).length;
  const total = findings.length - aiCount || 1;
  const first =
    findings.find((item) => item.severity === 'blocker' && item.origin !== 'semantic') ??
    findings.find((item) => item.origin !== 'semantic') ??
    findings[0];

  if (findings.length === 0) {
    return (
      <div className="risk-summary">
        <h2>本次扫描未发现风险</h2>
        <p className="risk-summary-lede">
          规则引擎没有返回阻断、警示或待核验项。可以切换规则预设后再扫一次，或前往发射台执行上线检查。
        </p>
      </div>
    );
  }

  return (
    <div className="risk-summary">
      <h2>风险分布</h2>
      <p className="risk-summary-lede">
        {trueBlockers
          ? '阻断风险会限制上线就绪分。选择一条发现核对代码证据。'
          : '按规则和文件查看当前发现，核对代码后纳入修复契约。'}
        {aiCount > 0 && ' 其中 ' + aiCount + ' 条为 AI 建议，需独立核实。'}
      </p>

      <div className="risk-meter" aria-hidden="true">
        <i className="blocker" style={{ width: `${(counts.blocker / total) * 100}%` }} />
        <i className="warning" style={{ width: `${(counts.warning / total) * 100}%` }} />
        <i className="missing" style={{ width: `${(counts.missing / total) * 100}%` }} />
      </div>
      <div className="risk-meter-legend">
        <span>
          <i className="dot blocker" />
          阻断<b className="mono">{counts.blocker}</b>
        </span>
        <span>
          <i className="dot warning" />
          警示<b className="mono">{counts.warning}</b>
        </span>
        <span>
          <i className="dot missing" />
          缺失<b className="mono">{counts.missing}</b>
        </span>
      </div>

      <div className="risk-summary-cols">
        {topRules.length > 0 && <section>
          <h3>高频规则</h3>
          <ul className="risk-rule-list">
            {topRules.map(([rule, count]) => (
              <li key={rule}>
                <span className="mono">{rule}</span>
                <b className="mono">{count}</b>
              </li>
            ))}
          </ul>
        </section>}
        <section>
          <h3>建议动作</h3>
          <p>
            {trueBlockers > 0
              ? `先核对 ${trueBlockers} 条已检测的阻断证据。`
              : aiCount === findings.length
                ? '逐条核实 AI 建议，再选择需要修复的项。'
                : '先核对警示和缺失项，再确定修复范围。'}
          </p>
          {first && (
            <button className="btn primary" type="button" onClick={() => onPick(first.id)}>
              检查第一条
              {first.origin === 'semantic' ? 'AI 建议' : first.severity === 'blocker' ? '阻断' : '风险'}
              <span className="btn-arrow" aria-hidden="true">
                →
              </span>
            </button>
          )}
        </section>
      </div>
      <RiskClusters />
    </div>
  );
}

export function RiskDetail() {
  const findings = useAppStore((state) => state.findings);
  const selectedId = useAppStore((state) => state.selectedFindingId);
  const files = useAppStore((state) => state.files);
  const graph = useAppStore((state) => state.graph);
  const checkedIds = useAppStore((state) => state.checkedIds);
  const setOverlay = useAppStore((state) => state.setOverlay);
  const setView = useAppStore((state) => state.setView);
  const clearSelection = useAppStore((state) => state.clearSelection);
  const setChecked = useAppStore((state) => state.setChecked);
  const compileContract = useAppStore((state) => state.compileContract);
  const focusNode = useAppStore((state) => state.focusNode);
  const focusFinding = useAppStore((state) => state.focusFinding);

  const [tab, setTab] = useState<'evidence' | 'impact' | 'priority'>('evidence');
  const finding = findings.find((item) => item.id === selectedId) ?? null;
  const priority = useMemo(
    () => (finding ? prioritizeFinding(finding, graph, files) : null),
    [finding, graph, files],
  );
  const chain = useMemo(
    () => (priority ? buildImpactChain(graph, priority.blast) : null),
    [graph, priority],
  );
  const fixPreview = useMemo(
    () => (finding ? buildFixPreview(finding, files) : null),
    [finding, files],
  );

  if (!finding || !priority || !chain) {
    return (
      <aside className="risk-detail panel-scroll">
        <RiskSummary findings={findings} onPick={(id) => focusFinding(id)} />
      </aside>
    );
  }

  const node = graph.nodes.find((item) => item.kind === 'file' && item.path === finding.file);
  const checked = checkedIds.includes(finding.id);
  const copyValue = [
    `${finding.ruleId} · ${finding.cwe} · ${finding.title}`,
    `${finding.file}:${finding.line}:${finding.column}`,
    finding.detail,
    `修复建议：${finding.suggestion}`,
    ...priority.blast.narrative,
  ].join('\n');

  return (
    <aside className="risk-detail panel-scroll" aria-label="风险详情与影响链">
      <header className="risk-detail-head">
        <div className="defect-top">
          <SeverityChip severity={finding.severity} />
          {finding.origin === 'semantic' && <span className="inbox-ai">AI 建议 · 待核实</span>}
          <span className="rule-id">{finding.ruleId}</span>
          <span className="cwe">{finding.cwe}</span>
          <button type="button" className="inbox-back" onClick={clearSelection}>
            查看分布
          </button>
        </div>
        <h2>{finding.title}</h2>
        <div className="risk-detail-meta">
          <span>{node ? LAYER_LABEL[node.layer] : '配置或依赖清单'}</span>
          <span>{finding.confidence === 'high' ? '高置信度' : '中等置信度'}</span>
          <span>{checked ? '已纳入修复' : '待处理'}</span>
        </div>
        <div className="risk-detail-actions">
          <button
            className="btn primary"
            type="button"
            onClick={() => {
              setChecked([finding.id], true);
              setView('repair');
            }}
          >
            <Icon name="zap" size={15} />
            智能体修复
          </button>
          <button className="btn" type="button" onClick={() => setOverlay('source')}>
            <Icon name="locate" size={15} />
            定位源码
          </button>
          <button
            className="btn"
            type="button"
            onClick={() => {
              setChecked([finding.id], true);
              compileContract();
            }}
          >
            {checked ? '生成修复契约' : '纳入并生成契约'}
          </button>
          <CopyButton value={copyValue} label="复制证据" title="复制规则、位置、证据与影响结论" />
        </div>
      </header>

      <div className="inbox-detail-tabs" aria-label="风险详情视图">
        {(
          [
            ['evidence', '证据与建议'],
            ['impact', '影响范围'],
            ['priority', '优先级依据'],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'evidence' && (
        <section className="inbox-evidence">
          <p>{finding.detail}</p>
          {files.some((file) => file.path === finding.file) && finding.line > 0 ? (
            <CodeSnippet path={finding.file} line={finding.line} severity={finding.severity} />
          ) : (
            <div className="inbox-raw">
              <code>
                {finding.file}:{finding.line}
              </code>
              <pre>{finding.excerpt}</pre>
            </div>
          )}
          <h3>修复建议</h3>
          <p>{finding.suggestion}</p>
          {fixPreview && (
            <div className="inbox-diff-card" aria-label="最小修改 Diff 预览">
              <div className="inbox-diff-head">
                <div>
                  <span className="inbox-diff-kicker">确定性最小补丁预览</span>
                  <strong>{fixPreview.title}</strong>
                </div>
                <div className="inbox-diff-actions">
                  <CopyButton value={fixPreview.diff} label="复制 Diff" title="复制 Diff（包含本地源码上下文）" />
                  <button className="btn tiny" type="button" title="保存保留原始行尾的补丁" onClick={() => {
                    downloadBlob(safeFileName(finding.ruleId) + '.patch', new Blob([fixPreview.diff], { type: 'text/x-diff;charset=utf-8' }));
                    notify('已生成补丁并请求下载', { tone: 'ok', key: 'download-patch' });
                  }}>下载补丁</button>
                </div>
              </div>
              <p className="inbox-diff-why">{fixPreview.rationale}</p>
              <div className="inbox-diff-lines mono" tabIndex={0}>
                {fixPreview.diff.slice(0, -1).split('\n').map((row, idx) => {
                  const kind = idx < 3 || row.startsWith('\\ No newline') ? 'meta' : row.startsWith('-')
                    ? 'del'
                    : row.startsWith('+')
                      ? 'add'
                      : 'ctx';
                  return (
                    <div key={idx} className={`inbox-diff-row ${kind}`}>
                      {row || ' '}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          {!fixPreview && <p className="inbox-manual-note">此项需人工修复，可将证据与边界纳入契约。</p>}
          <details>
            <summary>复检条件</summary>
            <p>重新扫描同一项目，核对风险与冻结文件变化，并运行项目的构建和回归检查。</p>
          </details>
        </section>
      )}
      {tab === 'priority' && (
        <section className="priority-evidence">
          <div className="section-head">
            <h3>建议优先分</h3>
            <span>{priority.score} / 100</span>
          </div>
          <ul>
            {priority.reasons.map((reason) => (
              <li key={reason.label}>
                <b>{reason.label}</b>
                <span>
                  {finding.origin === 'semantic' && reason.label === '置信度'
                    ? '来自 AI 建议的置信标记，需人工核实。'
                    : reason.evidence}
                </span>
                <em className="mono">
                  {reason.points > 0 ? '+' : ''}
                  {reason.points}
                </em>
              </li>
            ))}
          </ul>
        </section>
      )}
      {tab === 'impact' && (
        <section>
          <div className="section-head">
            <h3>风险影响链</h3>
            <span>{priority.blast.metrics.affectedFiles} 文件</span>
          </div>
          <ImpactChain
            chain={chain}
            onSelect={(path) => {
              focusNode(path);
              setView('architecture');
            }}
          />
          <div className="risk-boundary-summary">
            <div>
              <span>允许修改</span>
              <strong className="mono">{priority.blast.surgicalTargets.length}</strong>
            </div>
            <div>
              <span>冻结保护</span>
              <strong className="mono">{priority.blast.frozenWhitelist.length}</strong>
            </div>
            <div>
              <span>冲击指数</span>
              <strong className="mono">{priority.blast.score}</strong>
            </div>
          </div>
          <button className="btn" type="button" onClick={() => setView('architecture')}>
            <Icon name="architecture" size={15} />
            在架构中查看
          </button>
        </section>
      )}
    </aside>
  );
}
