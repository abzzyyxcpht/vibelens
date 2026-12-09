import { useEffect, useMemo, useState } from 'react';
import { projectFixImpact } from '../core/health/projection';
import type { Finding, FindingCategory, Severity } from '../core/types';
import { CATEGORY_LABEL } from '../core/types';
import { useAppStore } from '../state/store';
import { CodeSnippet } from './CodeSnippet';
import { CopyButton } from './CopyButton';
import { SeverityChip } from './SeverityChip';

const CATEGORY_KEYS: FindingCategory[] = [
  'secret',
  'permission',
  'xss',
  'deploy',
  'hollow',
  'visual',
  'dependency',
  'logic',
];
const SEVERITY_KEYS: Severity[] = ['blocker', 'warning', 'missing'];
const SEVERITY_TAB_LABEL: Record<Severity, string> = {
  blocker: '阻断',
  warning: '警示',
  missing: '缺失',
};

const ORIGIN_LABEL: Record<Finding['origin'], string> = {
  static: 'STATIC',
  supply: 'SUPPLY',
  semantic: 'AI 语义',
};

export function DefectPanel() {
  const files = useAppStore((state) => state.files);
  const graph = useAppStore((state) => state.graph);
  const dependencies = useAppStore((state) => state.dependencies);
  const sourceLabel = useAppStore((state) => state.source?.label ?? '未命名项目');
  const rulePreset = useAppStore((state) => state.rulePreset);
  const fileCount = files.length;
  const findings = useAppStore((state) => state.findings);
  const selectedFindingId = useAppStore((state) => state.selectedFindingId);
  const checkedIds = useAppStore((state) => state.checkedIds);
  const severityFilter = useAppStore((state) => state.severityFilter);
  const categoryFilter = useAppStore((state) => state.categoryFilter);
  const setSeverityFilter = useAppStore((state) => state.setSeverityFilter);
  const setCategoryFilter = useAppStore((state) => state.setCategoryFilter);
  const focusFinding = useAppStore((state) => state.focusFinding);
  const toggleChecked = useAppStore((state) => state.toggleChecked);
  const setChecked = useAppStore((state) => state.setChecked);
  const clearChecked = useAppStore((state) => state.clearChecked);
  const supplyStatus = useAppStore((state) => state.supplyStatus);
  const supplyStats = useAppStore((state) => state.supplyStats);
  const semanticStatus = useAppStore((state) => state.semanticStatus);
  const semanticNotice = useAppStore((state) => state.semanticNotice);
  const semanticStage = useAppStore((state) => state.semanticStage);
  const semanticCompression = useAppStore((state) => state.semanticCompression);
  const setOverlay = useAppStore((state) => state.setOverlay);
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());

  const counts = useMemo(() => {
    const result: Record<Severity, number> = { blocker: 0, warning: 0, missing: 0 };
    for (const finding of findings) result[finding.severity] += 1;
    return result;
  }, [findings]);

  const visible = useMemo(
    () =>
      findings.filter(
        (finding) =>
          (severityFilter === 'all' || finding.severity === severityFilter) &&
          (categoryFilter === 'all' || finding.category === categoryFilter),
      ),
    [findings, severityFilter, categoryFilter],
  );
  const shown = visible.slice(0, 200);

  const projection = useMemo(() => {
    if (fileCount === 0 || checkedIds.length === 0) return null;
    return projectFixImpact(
      {
        label: sourceLabel,
        files,
        graph,
        findings,
        dependencies,
        supplyDegraded: supplyStatus === 'offline',
        preset: rulePreset,
      },
      checkedIds,
    );
  }, [fileCount, checkedIds, sourceLabel, files, graph, findings, dependencies, supplyStatus, rulePreset]);

  const compression =
    semanticCompression && semanticCompression.sourceChars > 0
      ? {
          percent: Math.round(
            Math.max(0, 1 - semanticCompression.charCount / semanticCompression.sourceChars) * 100,
          ),
          tokens: (semanticCompression.tokens / 1000).toFixed(1),
          chars: (semanticCompression.charCount / 1000).toFixed(1),
        }
      : null;

  const warningGroups = useMemo(() => {
    const groups = new Map<string, Finding[]>();
    for (const finding of shown) {
      if (finding.severity !== 'warning') continue;
      const list = groups.get(finding.file) ?? [];
      list.push(finding);
      groups.set(finding.file, list);
    }
    return [...groups.entries()].sort(([left], [right]) => left.localeCompare(right));
  }, [shown]);
  const directFindings = useMemo(() => shown.filter((finding) => finding.severity !== 'warning'), [shown]);
  const warningIds = useMemo(() => warningGroups.flatMap(([, list]) => list.map((finding) => finding.id)), [warningGroups]);
  const caughtWarnings = warningIds.filter((id) => checkedIds.includes(id)).length;

  useEffect(() => {
    if (!selectedFindingId) return;
    const selected = findings.find((finding) => finding.id === selectedFindingId);
    if (selected?.severity === 'warning') {
      setOpenGroups((current) => (current.has(selected.file) ? current : new Set(current).add(selected.file)));
    }
  }, [selectedFindingId, findings]);

  const toggleGroup = (file: string) => {
    setOpenGroups((current) => {
      const next = new Set(current);
      if (next.has(file)) next.delete(file);
      else next.add(file);
      return next;
    });
  };

  const renderFinding = (finding: Finding) => {
    const selected = finding.id === selectedFindingId;
    const checked = checkedIds.includes(finding.id);
    return (
      <div
        key={finding.id}
        className={`defect-row ${selected ? 'selected' : ''}`}
        role="button"
        tabIndex={0}
        onClick={() => focusFinding(finding.id, { keepTab: true })}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            focusFinding(finding.id, { keepTab: true });
          }
        }}
      >
        <span className={`defect-spine ${finding.severity}`} aria-hidden="true" />
        <button
          className={`checkbox ${checked ? 'checked' : ''}`}
          type="button"
          aria-label={checked ? '取消勾选该缺陷' : '勾选该缺陷进入契约'}
          aria-pressed={checked}
          onClick={(event) => {
            event.stopPropagation();
            toggleChecked(finding.id);
          }}
        >
          ✓
        </button>
        <div>
          <div className="defect-top">
            <SeverityChip severity={finding.severity} />
            <span className="rule-id">{finding.ruleId}</span>
            <span className="cwe">{finding.cwe}</span>
            {finding.origin !== 'static' && (
              <span className={`origin-badge ${finding.origin}`}>{ORIGIN_LABEL[finding.origin]}</span>
            )}
            {finding.confidence === 'medium' && <span className="cwe">MED</span>}
          </div>
          <div className="defect-title">{finding.title}</div>
          <div className="defect-loc" title={`${finding.file}:${finding.line}`}>
            <span>{finding.file}:{finding.line}</span>
            <CopyButton
              value={`${finding.file}:${finding.line}`}
              label=""
              title="复制文件路径与行号"
              className="copy-icon-only"
            />
          </div>
          <div className="defect-excerpt" title={finding.excerpt}>
            {finding.excerpt}
          </div>
          {selected && (
            <div className="defect-expanded">
              <CodeSnippet path={finding.file} line={finding.line} severity={finding.severity} />
              <p className="defect-detail">{finding.detail}</p>
              <p className="defect-suggestion">
                <span>修复建议</span>
                {finding.suggestion}
              </p>
              <div className="defect-actions">
                <button className="btn tiny" type="button" onClick={() => setOverlay('source')}>
                  源码显微镜
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  if (fileCount === 0) {
    return (
      <div className="panel-scroll">
        <div className="blast-empty">
          <p>接入源码后，右栏会按严重度列出缺陷，并锚定到文件、行号与 CWE。</p>
          <dl className="panel-preview">
            <div>
              <dt>缺陷</dt>
              <dd>密钥泄露 / 注入风险 / 部署崩坏 / 空壳代码 / 视觉 AI 味</dd>
            </div>
            <div>
              <dt>冲击波</dt>
              <dd>波及文件、跨层边、手术靶点与冻结白名单</dd>
            </div>
            <div>
              <dt>契约</dt>
              <dd>TRAE SOLO 规格、规则与最小修改 Diff</dd>
            </div>
          </dl>
          <p className="panel-preview-hint">不知道从哪开始？点画布中央的「开始演示」，用真实样本走一遍闭环。</p>
        </div>
      </div>
    );
  }

  const supplyLabel =
    supplyStatus === 'loading'
      ? '供应链核验中'
      : supplyStatus === 'offline'
        ? '供应链离线兜底'
        : supplyStatus === 'ready'
          ? `供应链 ${supplyStats?.network ?? 0} 已核验`
          : '供应链待核验';
  const modeLabel = semanticStatus === 'done' ? '确定性 + 语义深诊' : '确定性引擎';

  return (
    <>
      <div className="defect-head">
        <div className="analysis-mode-row">
          <span className="mode-state">
            模式 · {modeLabel}
            <span className="mode-supply">{supplyLabel}</span>
            {compression && semanticStatus === 'done' && (
              <span className="mode-supply" title="AST 预切片相对全仓源码的字符压缩率">
                {compression.percent > 0
                  ? `压缩 ${compression.percent}% · ${compression.chars}k 字符`
                  : `${compression.chars}k 字符滑窗`}
                {' · '}约 {compression.tokens}k tokens
              </span>
            )}
          </span>
        </div>
        {semanticStatus === 'running' && semanticStage && (
          <div className="semantic-notice">深诊阶段 · {semanticStage}</div>
        )}
        {projection && (
          <div className="fix-projection" title="按当前健康分口径推算：清除已勾选缺陷后的预计就绪分，不写入快照">
            <span className="fp-label">修复预演</span>
            <span className="fp-score">
              {projection.before} <span className="fp-arrow">→</span> <strong>{projection.after}</strong>
            </span>
            <span className="fp-meta">
              {projection.after <= projection.before && projection.remainingBlockers > 0
                ? `消除 ${projection.blockersCleared} 阻断 · 余 ${projection.remainingBlockers} 阻断封顶`
                : `消除 ${projection.blockersCleared} 阻断 · ${projection.warningsCleared} 警示`}
            </span>
          </div>
        )}
        {semanticNotice && <div className="semantic-notice">{semanticNotice}</div>}
        <div className="defect-head-top">
          <span className="defect-head-title">缺陷溯源 / {visible.length}</span>
          <div className="defect-head-actions">
            <button
              className="btn tiny quiet"
              type="button"
              onClick={() => setChecked(visible.map((finding) => finding.id), true)}
            >
              全选
            </button>
            <button className="btn tiny quiet" type="button" onClick={clearChecked}>
              清空
            </button>
            <button className="btn tiny quiet" type="button" onClick={() => setOverlay('rules')}>
              规则与扩展
            </button>
          </div>
        </div>
        <div className="filter-row">
          <button
            className={`chip ${severityFilter === 'all' ? 'active' : ''}`}
            type="button"
            onClick={() => setSeverityFilter('all')}
          >
            全部<span className="n">{findings.length}</span>
          </button>
          {SEVERITY_KEYS.map((severity) => (
            <button
              key={severity}
              className={`chip ${severityFilter === severity ? 'active' : ''}`}
              type="button"
              onClick={() => setSeverityFilter(severity)}
            >
              {SEVERITY_TAB_LABEL[severity]}
              <span className="n">{counts[severity]}</span>
            </button>
          ))}
          <select
            className="category-select"
            value={categoryFilter}
            aria-label="按类别过滤"
            onChange={(event) => setCategoryFilter(event.target.value as FindingCategory | 'all')}
          >
            <option value="all">全部类别</option>
            {CATEGORY_KEYS.map((category) => (
              <option key={category} value={category}>
                {CATEGORY_LABEL[category]}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="defect-list">
        {shown.length === 0 && <div className="blank-note">当前过滤条件下没有缺陷。切换类别或载入其他源码。</div>}
        {directFindings.map(renderFinding)}

        {warningGroups.length > 0 && (
          <div className="warning-section">
            <div className="warning-section-head">
              <span>警示分组 · {warningIds.length}</span>
              <span>
                已勾选 {caughtWarnings}/{warningIds.length}
                <button
                  className="inline-link"
                  type="button"
                  onClick={() => setOpenGroups(new Set(warningGroups.map(([file]) => file)))}
                >
                  展开
                </button>
                <button className="inline-link" type="button" onClick={() => setOpenGroups(new Set())}>
                  收起
                </button>
              </span>
            </div>
            {warningGroups.map(([file, list]) => {
              const open = openGroups.has(file);
              const allChecked = list.every((finding) => checkedIds.includes(finding.id));
              const rules = [...new Set(list.map((finding) => finding.ruleId))].slice(0, 3).join(' / ');
              return (
                <div className="warning-group" key={file}>
                  <div
                    className="warning-group-head"
                    role="button"
                    tabIndex={0}
                    onClick={() => toggleGroup(file)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        toggleGroup(file);
                      }
                    }}
                  >
                    <button
                      className={`checkbox ${allChecked ? 'checked' : ''}`}
                      type="button"
                      aria-label={allChecked ? '取消勾选该组' : '勾选该组警示'}
                      aria-pressed={allChecked}
                      onClick={(event) => {
                        event.stopPropagation();
                        setChecked(list.map((finding) => finding.id), !allChecked);
                      }}
                    >
                      ✓
                    </button>
                    <span className="group-toggle">{open ? '−' : '+'}</span>
                    <span className="group-file" title={file}>
                      {file}
                    </span>
                    <span className="group-count">×{list.length}</span>
                    <span className="group-rules">{rules}</span>
                  </div>
                  {open && <div className="warning-group-body">{list.map(renderFinding)}</div>}
                </div>
              );
            })}
          </div>
        )}

        {visible.length > shown.length && (
          <div className="list-note">仅显示前 {shown.length} 条缺陷，请用过滤条件收窄范围。</div>
        )}
      </div>
    </>
  );
}
