import { useEffect, useMemo, useState } from 'react';
import type { PrioritizedFinding } from '../core/audit/priority';
import { selectFindingPriorities } from '../state/findingPriorities';
import { projectFixImpact } from '../core/health/projection';
import type { Finding, FindingCategory, Severity, SourceFile } from '../core/types';
import { CATEGORY_LABEL } from '../core/types';
import { useAppStore } from '../state/store';
import { CodeSnippet } from './CodeSnippet';
import { openContextMenu } from './ContextMenu';
import type { ContextMenuItem } from './ContextMenu';
import { CopyButton } from './CopyButton';
import { SeverityChip } from './SeverityChip';
import { Icon } from './icons';
import { groupRiskFiles } from './sourceReader';
import { copyWithFeedback } from '../lib/clipboard';
import '../styles/risk-inbox.css';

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
  static: '静态规则',
  supply: '供应链',
  semantic: 'AI 建议 · 待核实',
};

type RiskSort = 'priority' | 'severity' | 'impact' | 'path';

// Session-only: retain a project's queue when switching views without persisting search terms on disk.
const queueMemory = new WeakMap<
  SourceFile[],
  { query: string; byFile: boolean; onlyChecked: boolean }
>();

function initialSort(): RiskSort {
  try {
    const value = localStorage.getItem('vibelens.riskSort');
    if (value === 'priority' || value === 'severity' || value === 'impact' || value === 'path')
      return value;
  } catch {
    /* 本地存储不可用时使用建议优先级 */
  }
  return 'priority';
}

function FileGroup({
  path,
  items,
  checked,
  onCheck,
  render,
}: {
  path: string;
  items: PrioritizedFinding[];
  checked: Set<string>;
  onCheck: (ids: string[], checked: boolean) => void;
  render: (item: PrioritizedFinding) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState(40);
  const selectedCount = items.filter((item) => checked.has(item.finding.id)).length;
  return (
    <div className="inbox-group">
      <div className="inbox-group-bar">
        <button
          type="button"
          className="inbox-group-title"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <Icon name="file" size={15} />
          <span>{path}</span>
          <strong>{items.length}</strong>
        </button>
        <button
          type="button"
          className="btn tiny quiet"
          onClick={() =>
            onCheck(
              items.map((item) => item.finding.id),
              selectedCount !== items.length,
            )
          }
        >
          {selectedCount === items.length ? '移出本组' : '纳入本组'}
        </button>
      </div>
      {open && (
        <>
          {items.slice(0, limit).map(render)}
          {items.length > limit && (
            <button className="btn tiny" type="button" onClick={() => setLimit(limit + 40)}>
              继续显示
            </button>
          )}
        </>
      )}
    </div>
  );
}

export function DefectPanel({
  workspace = false,
  onInspect,
}: {
  workspace?: boolean;
  onInspect?: () => void;
}) {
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
  const openSource = useAppStore((state) => state.openSource);
  const setView = useAppStore((state) => state.setView);
  const supplyStatus = useAppStore((state) => state.supplyStatus);
  const supplyStats = useAppStore((state) => state.supplyStats);
  const semanticStatus = useAppStore((state) => state.semanticStatus);
  const semanticNotice = useAppStore((state) => state.semanticNotice);
  const semanticStage = useAppStore((state) => state.semanticStage);
  const semanticCompression = useAppStore((state) => state.semanticCompression);
  const setOverlay = useAppStore((state) => state.setOverlay);
  const [query, setQuery] = useState(() => (workspace ? (queueMemory.get(files)?.query ?? '') : ''));
  const [sort, setSort] = useState<RiskSort>(initialSort);

  const [byFile, setByFile] = useState(() => workspace && (queueMemory.get(files)?.byFile ?? false));
  const [onlyChecked, setOnlyChecked] = useState(
    () => workspace && (queueMemory.get(files)?.onlyChecked ?? false),
  );
  useEffect(() => {
    if (workspace) queueMemory.set(files, { query, byFile, onlyChecked });
  }, [workspace, files, query, byFile, onlyChecked]);
  const [limit, setLimit] = useState(80);
  const checkedSet = useMemo(() => new Set(checkedIds), [checkedIds]);
  const counts = useMemo(() => {
    const result: Record<Severity, number> = { blocker: 0, warning: 0, missing: 0 };
    for (const finding of findings) result[finding.severity] += 1;
    return result;
  }, [findings]);

  const prioritized = selectFindingPriorities(findings, graph, files);
  const visible = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase('zh-CN');
    const filtered = prioritized.filter(({ finding }) => {
      if (onlyChecked && !checkedSet.has(finding.id)) return false;
      if (severityFilter !== 'all' && finding.severity !== severityFilter) return false;
      if (categoryFilter !== 'all' && finding.category !== categoryFilter) return false;
      if (!needle) return true;
      return [
        finding.title,
        finding.file,
        finding.ruleId,
        finding.cwe,
        ORIGIN_LABEL[finding.origin],
        CATEGORY_LABEL[finding.category],
        finding.detail,
      ]
        .join(' ')
        .toLocaleLowerCase('zh-CN')
        .includes(needle);
    });
    if (sort === 'path') {
      filtered.sort(
        (a, b) =>
          a.finding.file.localeCompare(b.finding.file) ||
          a.finding.line - b.finding.line ||
          a.finding.id.localeCompare(b.finding.id),
      );
    } else if (sort === 'impact') {
      filtered.sort((a, b) => b.blast.score - a.blast.score || a.finding.id.localeCompare(b.finding.id));
    } else if (sort === 'severity') {
      const rank: Record<Severity, number> = { blocker: 0, warning: 1, missing: 2 };
      filtered.sort(
        (a, b) =>
          rank[a.finding.severity] - rank[b.finding.severity] ||
          a.finding.id.localeCompare(b.finding.id),
      );
    }
    return filtered;
  }, [prioritized, query, severityFilter, categoryFilter, sort, onlyChecked, checkedSet]);
  const shown = visible.slice(0, limit);
  const groups = useMemo(() => (byFile ? groupRiskFiles(visible) : []), [byFile, visible]);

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
  }, [
    fileCount,
    checkedIds,
    sourceLabel,
    files,
    graph,
    findings,
    dependencies,
    supplyStatus,
    rulePreset,
  ]);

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

  /** 右键菜单与快捷键总览里的列表键位保持一致：Enter 定位源码，X 切换是否纳入契约。 */
  const rowMenu = (finding: Finding, checked: boolean): ContextMenuItem[] => [
    {
      id: 'inspect',
      label: '查看证据',
      icon: 'info',
      run: () => {
        focusFinding(finding.id, { keepTab: true });
        onInspect?.();
      },
    },
    {
      id: 'source',
      label: '定位源码',
      icon: 'file',
      hint: 'Enter',
      run: () => openSource(finding.file, finding.line),
    },
    {
      id: 'graph',
      label: '在架构中查看',
      icon: 'architecture',
      run: () => {
        focusFinding(finding.id, { keepTab: true });
        setView('architecture');
      },
    },
    {
      id: 'check',
      label: checked ? '移出修复契约' : '纳入修复契约',
      icon: 'checkSquare',
      hint: 'X',
      danger: checked,
      run: () => toggleChecked(finding.id),
    },
    {
      id: 'copy-location',
      label: '复制位置',
      icon: 'link',
      run: () => void copyWithFeedback(`${finding.file}:${finding.line}`, `已复制 ${finding.file}:${finding.line}`),
    },
    {
      id: 'copy-detail',
      label: '复制风险详情',
      icon: 'book',
      run: () =>
        void copyWithFeedback(
          [
            `${SEVERITY_TAB_LABEL[finding.severity]} · ${finding.title}`,
            `${finding.file}:${finding.line}`,
            `规则 ${finding.ruleId} · ${finding.cwe}`,
            finding.detail,
            `建议：${finding.suggestion}`,
          ].join('\n'),
          `已复制「${finding.title}」的详情`,
        ),
    },
  ];

  /** 列表获得焦点时的按键：J / ↓ 下一条，K / ↑ 上一条，X 切换勾选，Enter 定位源码。 */
  const onRowKey = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    // 带 Ctrl / ⌘ / Alt 的组合属于全局快捷键（如 Ctrl+K），不能当成列表里的单键处理。
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const findingId = event.currentTarget.dataset.findingId;
    const row = visible.find((item) => item.finding.id === findingId);
    const step = event.key === 'ArrowDown' || event.key === 'j' ? 1 : event.key === 'ArrowUp' || event.key === 'k' ? -1 : 0;
    if (step !== 0) {
      event.preventDefault();
      const entries = Array.from(
        event.currentTarget.closest('.defect-list')?.querySelectorAll<HTMLButtonElement>('.inbox-open') ?? [],
      );
      const index = entries.indexOf(event.currentTarget) + step;
      entries[Math.max(0, Math.min(entries.length - 1, index))]?.focus();
      return;
    }
    if (!row) return;
    if (event.key === 'x' || event.key === 'X') {
      event.preventDefault();
      toggleChecked(row.finding.id);
    } else if (event.key === 'Enter') {
      // 按钮原生会在 Enter 时触发点击（查看证据）；这里改为与快捷键总览一致的「定位源码」。
      event.preventDefault();
      openSource(row.finding.file, row.finding.line);
    }
  };

  const renderFinding = ({ finding, blast }: PrioritizedFinding) => {
    const selected = finding.id === selectedFindingId;
    const checked = checkedSet.has(finding.id);
    return (
      <div
        key={finding.id}
        className={'defect-row inbox-risk-row' + (selected ? ' selected' : '')}
        onContextMenu={(event) => {
          // 与常见工具一致：右键先选中这一行，让菜单的作用对象高亮可见。
          focusFinding(finding.id, { keepTab: true });
          onInspect?.();
          openContextMenu(event, rowMenu(finding, checked), finding.title);
        }}
      >
        <button
          className={'checkbox' + (checked ? ' checked' : '')}
          type="button"
          aria-label={(checked ? '从契约移除 ' : '加入修复契约 ') + finding.title}
          aria-pressed={checked}
          onClick={() => toggleChecked(finding.id)}
        >
          ✓
        </button>
        <button
          type="button"
          className="inbox-open"
          aria-pressed={selected}
          data-finding-id={finding.id}
          onClick={() => {
            focusFinding(finding.id, { keepTab: true });
            onInspect?.();
          }}
          onKeyDown={onRowKey}
        >
          <span className="inbox-title">
            <SeverityChip severity={finding.severity} />
            <b>{finding.title}</b>
          </span>
          <span className="inbox-loc">
            {finding.file}:{finding.line}
          </span>
          <span className="inbox-signals">
            <span>{finding.ruleId}</span>
            {finding.origin !== 'static' && <span>{ORIGIN_LABEL[finding.origin]}</span>}
            {blast.metrics.affectedFiles > 1 && <span>波及 {blast.metrics.affectedFiles} 文件</span>}
          </span>
        </button>
        {!workspace && selected && (
          <div className="inbox-drawer-evidence">
            <CodeSnippet path={finding.file} line={finding.line} severity={finding.severity} />
            <p>{finding.detail}</p>
            <p>{finding.suggestion}</p>
            <CopyButton value={finding.file + ':' + finding.line} label="复制位置" />
            <button className="btn tiny" type="button" onClick={() => setOverlay('source')}>
              源码显微镜
            </button>
          </div>
        )}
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
          <p className="panel-preview-hint">
            不知道从哪开始？点画布中央的「开始演示」，用真实样本走一遍闭环。
          </p>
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
        {semanticStatus === 'running' && semanticStage && (
          <div className="semantic-notice">深诊阶段 · {semanticStage}</div>
        )}
        {!workspace && projection && (
          <div
            className="fix-projection"
            title="按当前健康分口径推算：清除已勾选缺陷后的预计就绪分，不写入快照"
          >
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
          <span className="defect-head-title">
            处理队列 <b>{visible.length}</b>
          </span>
          <div className="defect-head-actions">
            <button
              className="btn tiny quiet"
              type="button"
              disabled={visible.length === 0}
              onClick={() =>
                setChecked(
                  visible.map((item) => item.finding.id),
                  true,
                )
              }
            >
              纳入筛选结果
            </button>
            <button
              className="btn tiny quiet"
              type="button"
              disabled={!checkedIds.length}
              onClick={clearChecked}
            >
              清空勾选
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
            aria-pressed={severityFilter === 'all'}
            onClick={() => setSeverityFilter('all')}
          >
            全部<span className="n">{findings.length}</span>
          </button>
          {SEVERITY_KEYS.map((severity) => (
            <button
              key={severity}
              className={`chip ${severityFilter === severity ? 'active' : ''}`}
              type="button"
              aria-pressed={severityFilter === severity}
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
        <div className="risk-query-row">
          <input
            id="risk-search"
            className="text-input risk-search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索路径、规则、CWE 或风险说明"
            aria-label="搜索当前项目风险"
            autoComplete="off"
          />
          <select
            className="category-select risk-sort"
            value={sort}
            aria-label="风险排序方式"
            onChange={(event) => {
              const value = event.target.value as RiskSort;
              setSort(value);
              try {
                localStorage.setItem('vibelens.riskSort', value);
              } catch {
                /* 本地存储不可用时仅本次生效 */
              }
            }}
          >
            <option value="priority">建议优先级</option>
            <option value="severity">严重程度</option>
            <option value="impact">影响范围</option>
            <option value="path">文件路径</option>
          </select>
        </div>
        {workspace && (
          <div className="inbox-options">
            <div className="inbox-segment" aria-label="风险分组方式">
              <button type="button" aria-pressed={!byFile} onClick={() => setByFile(false)}>
                逐条查看
              </button>
              <button type="button" aria-pressed={byFile} onClick={() => setByFile(true)}>
                按文件
              </button>
            </div>
            <label className="inbox-checked">
              <input
                type="checkbox"
                checked={onlyChecked}
                onChange={(e) => setOnlyChecked(e.target.checked)}
              />
              仅看已勾选
            </label>
          </div>
        )}
      </div>

      <div className="defect-list" aria-label="风险列表">
        {!visible.length && (
          <div className="blank-note">
            当前筛选下没有匹配风险。
            <button
              type="button"
              className="btn tiny"
              onClick={() => {
                setQuery('');
                setSeverityFilter('all');
                setCategoryFilter('all');
                setOnlyChecked(false);
              }}
            >
              重置筛选
            </button>
          </div>
        )}
        {byFile
          ? groups
              .slice(0, limit)
              .map(([path, items]) => (
                <FileGroup
                  key={path}
                  path={path}
                  items={items}
                  checked={checkedSet}
                  onCheck={setChecked}
                  render={renderFinding}
                />
              ))
          : shown.map(renderFinding)}
        {(byFile ? groups.length : visible.length) > limit && (
          <button type="button" className="btn" onClick={() => setLimit(limit + 80)}>
            显示更多结果
          </button>
        )}
      </div>
      <details className="inbox-diagnostics">
        <summary>扫描来源</summary>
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
      </details>
    </>
  );
}
