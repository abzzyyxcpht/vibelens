import { useMemo, useState } from 'react';
import {
  compileContextCapsule,
  type CapsuleTargetFormat,
  type CapsuleTokenBreakdown,
} from '../core/compiler/contextCapsule';
import { downloadText } from '../core/ingest/download';
import { formatNumber } from '../core/utils/hash';
import { basename } from '../core/utils/path';
import { copyWithFeedback } from '../lib/clipboard';
import { safeFileName } from '../lib/export';
import { useAppStore } from '../state/store';
import { notify } from '../state/toast';
import { Icon } from './icons';
import { OverlayShell } from './OverlayShell';

const FORMAT_OPTIONS: { id: CapsuleTargetFormat; label: string; suffix: string; hint: string }[] = [
  { id: 'trae', label: 'TRAE SOLO', suffix: 'trae', hint: 'Markdown 手术包与只读边界，直接粘贴给 TRAE Builder / SOLO' },
  { id: 'claude', label: 'Claude Code', suffix: 'claude', hint: 'XML 结构化标签上下文，适配 Claude Code 精准编辑协议' },
  { id: 'codex', label: 'Codex · Kimi', suffix: 'codex', hint: '紧凑补丁简报与核验清单，适配 Codex CLI / Kimi Code' },
];

const BREAKDOWN_META: {
  key: keyof CapsuleTokenBreakdown;
  label: string;
  colorName: string;
}[] = [
  { key: 'source', label: '目标源码', colorName: '钴蓝' },
  { key: 'callers', label: '上游契约', colorName: '铜色' },
  { key: 'callees', label: '下游骨架', colorName: '钢蓝' },
  { key: 'guard', label: '冻结护栏', colorName: '翡翠' },
];

/** 多端 AI 上下文手术包工作台：零缺陷时亦可为任意文件生成精简上下文与只读护栏，量化 Token 压缩与分项构成。 */
export function ContextCapsuleOverlay() {
  const source = useAppStore((state) => state.source);
  const files = useAppStore((state) => state.files);
  const parsed = useAppStore((state) => state.parsed);
  const graph = useAppStore((state) => state.graph);
  const findings = useAppStore((state) => state.findings);
  const dependencies = useAppStore((state) => state.dependencies);
  const selectedPath = useAppStore((state) => state.selectedPath);
  const sourceFile = useAppStore((state) => state.sourcePathOverride);
  const setOverlay = useAppStore((state) => state.setOverlay);

  const orderedFiles = useMemo(() => {
    const nodeByPath = new Map(
      graph.nodes.filter((node) => node.kind === 'file').map((node) => [node.path, node]),
    );
    const riskCount = new Map<string, number>();
    for (const finding of findings) {
      riskCount.set(finding.file, (riskCount.get(finding.file) ?? 0) + 1);
    }
    return [...files].sort((a, b) => {
      const aRisk = riskCount.get(a.path) ?? 0;
      const bRisk = riskCount.get(b.path) ?? 0;
      if (aRisk !== bRisk) return bRisk - aRisk;
      const aNode = nodeByPath.get(a.path);
      const bNode = nodeByPath.get(b.path);
      const aDeg = (aNode?.fanIn ?? 0) + (aNode?.fanOut ?? 0);
      const bDeg = (bNode?.fanIn ?? 0) + (bNode?.fanOut ?? 0);
      if (aDeg !== bDeg) return bDeg - aDeg;
      return a.path.localeCompare(b.path);
    });
  }, [files, graph.nodes, findings]);

  const initialPath = useMemo(() => {
    if (selectedPath && files.some((item) => item.path === selectedPath)) return selectedPath;
    if (sourceFile && files.some((item) => item.path === sourceFile)) return sourceFile;
    return orderedFiles[0]?.path ?? '';
  }, [selectedPath, sourceFile, files, orderedFiles]);

  const [targetPath, setTargetPath] = useState(initialPath);
  const [targetFormat, setTargetFormat] = useState<CapsuleTargetFormat>('trae');
  const [includeSource, setIncludeSource] = useState(true);
  const [includeCallers, setIncludeCallers] = useState(true);
  const [includeCallees, setIncludeCallees] = useState(true);
  const [includeGuard, setIncludeGuard] = useState(true);

  const activePath = files.some((item) => item.path === targetPath) ? targetPath : initialPath;
  const activeFormatMeta = FORMAT_OPTIONS.find((item) => item.id === targetFormat) ?? FORMAT_OPTIONS[0];

  const capsule = useMemo(() => {
    if (!activePath) return null;
    return compileContextCapsule({
      projectLabel: source?.label ?? '未命名项目',
      targetPath: activePath,
      files,
      parsed,
      graph,
      findings,
      dependencies,
      options: {
        includeSource,
        includeCallers,
        includeCallees,
        includeGuard,
        targetFormat,
      },
    });
  }, [
    activePath,
    source?.label,
    files,
    parsed,
    graph,
    findings,
    dependencies,
    includeSource,
    includeCallers,
    includeCallees,
    includeGuard,
    targetFormat,
  ]);

  const ratioPercent = capsule && capsule.fullRepoTokens > 0
    ? Math.max(2, Math.min(100, Math.round((capsule.capsuleTokens / capsule.fullRepoTokens) * 100)))
    : 100;

  const breakdownItems = useMemo(() => {
    if (!capsule) return [];
    const total =
      capsule.tokenBreakdown.source +
      capsule.tokenBreakdown.callers +
      capsule.tokenBreakdown.callees +
      capsule.tokenBreakdown.guard;
    return BREAKDOWN_META.map((meta) => {
      const tokens = capsule.tokenBreakdown[meta.key];
      const percent = total > 0 ? Math.round((tokens / total) * 100) : 0;
      return { ...meta, tokens, percent };
    });
  }, [capsule]);

  const breakdownTotal = breakdownItems.reduce((sum, item) => sum + item.tokens, 0);
  const previewFileName = capsule
    ? `${basename(capsule.targetPath)}-${activeFormatMeta.suffix}-context.md`
    : '';

  const copyCapsule = () => {
    if (!capsule) return;
    void copyWithFeedback(
      capsule.markdown,
      `已复制 ${basename(capsule.targetPath)} 的 ${activeFormatMeta.label} 上下文包（约 ${formatNumber(capsule.capsuleTokens)} tokens）`,
    );
  };

  const downloadCapsule = () => {
    if (!capsule) return;
    downloadText(
      `${safeFileName(basename(capsule.targetPath))}-${activeFormatMeta.suffix}-context.md`,
      capsule.markdown,
    );
    notify(`已导出 ${activeFormatMeta.label} 上下文手术包 Markdown`, { key: 'capsule-md', tone: 'ok' });
  };

  return (
    <OverlayShell
      title="AI 上下文手术包"
      caption="按真实 AST 切片与冲击波只读边界生成最小上下文，适配 TRAE SOLO、Claude Code 与 Codex / Kimi 精准开发或重构。"
      wide
      onClose={() => setOverlay('none')}
    >
      {!capsule ? (
        <p className="capsule-empty">当前工作区尚无已解析文件，请先接入项目或内置样本。</p>
      ) : (
        <div className="capsule-workbench">
          <section className="capsule-budget" aria-label="上下文 Token 压缩与分项统计">
            <div className="capsule-budget-head">
              <span>
                全仓估算 <b className="mono">{formatNumber(capsule.fullRepoTokens)}</b> tok → 手术包{' '}
                <b className="mono">{formatNumber(capsule.capsuleTokens)}</b> tok（占全仓{' '}
                <b className="mono">{ratioPercent}%</b>）
              </span>
              <strong className="capsule-saved mono">
                压缩 {capsule.savedPercent}%（省去 {formatNumber(capsule.savedTokens)} tok）
              </strong>
            </div>

            <div className="capsule-bar" role="img" aria-label="上下文四大切片 Token 占比条">
              {breakdownTotal > 0 &&
                breakdownItems
                  .filter((item) => item.tokens > 0)
                  .map((item) => (
                    <span
                      key={item.key}
                      className={`capsule-seg capsule-seg-${item.key}`}
                      style={{ flexGrow: item.tokens }}
                      title={`${item.label}（${item.colorName}）：${formatNumber(item.tokens)} tok（${item.percent}%）`}
                    />
                  ))}
            </div>

            <ul className="capsule-breakdown-list" aria-label="四大切片 Token 分项图例">
              {breakdownItems.map((item) => (
                <li
                  key={item.key}
                  className={item.tokens === 0 ? 'capsule-breakdown-item zero' : 'capsule-breakdown-item'}
                >
                  <span className={`capsule-swatch capsule-swatch-${item.key}`} aria-hidden="true" />
                  <span className="capsule-breakdown-label">{item.label}</span>
                  <span className="capsule-breakdown-val mono">
                    {formatNumber(item.tokens)} tok · {item.percent}%
                  </span>
                </li>
              ))}
            </ul>

            <p className="capsule-bar-legend">
              色段编码：钴蓝 目标源码 · 铜色 上游契约 · 钢蓝 下游骨架 · 翡翠 冻结护栏（浅槽为未启用切片；总包另含模块档案与执行协议，按中英字符比例确定性估算）
            </p>
            <p className="capsule-bar-legend">
              Token 为本地确定性估算值，不是模型实际计量结果；实际消耗以所调用模型返回的 usage 为准
            </p>
          </section>

          <div className="capsule-grid">
            <aside className="capsule-controls" aria-label="切片参数">
              <div className="capsule-format-group">
                <span className="capsule-format-title">目标格式</span>
                <div className="capsule-format-seg" role="radiogroup" aria-label="选择目标 AI 工具格式">
                  {FORMAT_OPTIONS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      role="radio"
                      aria-checked={targetFormat === item.id}
                      className={targetFormat === item.id ? 'capsule-format-btn active' : 'capsule-format-btn'}
                      onClick={() => setTargetFormat(item.id)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
                <span className="capsule-format-hint">{activeFormatMeta.hint}</span>
              </div>

              <label className="capsule-field">
                <span>目标文件</span>
                <select
                  className="category-select"
                  aria-label="选择目标文件"
                  value={activePath}
                  onChange={(event) => setTargetPath(event.target.value)}
                >
                  {orderedFiles.map((file) => (
                    <option key={file.path} value={file.path}>
                      {file.path}
                    </option>
                  ))}
                </select>
              </label>

              <fieldset className="capsule-toggles">
                <legend>切片组成</legend>
                <label>
                  <input
                    type="checkbox"
                    checked={includeSource}
                    onChange={(event) => setIncludeSource(event.target.checked)}
                  />
                  <span>目标文件带行号源码</span>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={includeCallers}
                    onChange={(event) => setIncludeCallers(event.target.checked)}
                  />
                  <span>上游调用契约（{capsule.callers.length} 文件）</span>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={includeCallees}
                    onChange={(event) => setIncludeCallees(event.target.checked)}
                  />
                  <span>下游导出骨架（{capsule.callees.length} 文件）</span>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={includeGuard}
                    onChange={(event) => setIncludeGuard(event.target.checked)}
                  />
                  <span>只读冻结护栏（{capsule.frozenPaths.length} 文件）</span>
                </label>
              </fieldset>

              <dl className="capsule-facts">
                <div>
                  <dt>上游调用方</dt>
                  <dd className="mono">{capsule.callers.length} 个文件</dd>
                </div>
                <div>
                  <dt>下游接口</dt>
                  <dd className="mono">{capsule.callees.length} 个文件</dd>
                </div>
                <div>
                  <dt>冻结护栏</dt>
                  <dd className="mono">{capsule.frozenPaths.length} 个只读</dd>
                </div>
                <div>
                  <dt>静态风险</dt>
                  <dd className="mono">{capsule.targetFindings.length} 条记录</dd>
                </div>
              </dl>

              <div className="capsule-actions">
                <button type="button" className="btn primary" onClick={copyCapsule}>
                  <Icon name="file" size={14} />
                  复制上下文
                </button>
                <button type="button" className="btn" onClick={downloadCapsule}>
                  <Icon name="download" size={14} />
                  下载 .md
                </button>
              </div>
            </aside>

            <div className="capsule-preview-wrap">
              <div className="capsule-preview-head">
                <span className="mono">{previewFileName}</span>
                <span className="mono">
                  {activeFormatMeta.label} · {capsule.markdown.split('\n').length} 行
                </span>
              </div>
              <pre className="capsule-preview mono">{capsule.markdown}</pre>
            </div>
          </div>
        </div>
      )}
    </OverlayShell>
  );
}
