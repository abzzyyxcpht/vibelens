import { useMemo, useState } from 'react';
import { selectMeasuredPriorities } from '../../state/findingPriorities';
import { recommendCycleBreaks } from '../../core/graph/cycleBreak';
import { computeStackComposition } from '../../core/health/composition';
import { collectParseCoverage, describeParseCoverage, incompleteParse } from '../../core/health/parseCoverage';
import { buildOnboardingBrief, renderOnboardingMarkdown } from '../../core/health/onboarding';
import {
  buildHealthPassport,
  computeHealthSnapshot,
  HEALTH_DIMENSION_LABEL,
  HEALTH_DIMENSION_ORDER,
} from '../../core/health/metrics';
import { downloadText } from '../../core/ingest/download';
import { LAYER_LABEL, LAYER_ORDER } from '../../core/types';
import type { HealthSnapshot, LayerId, Severity } from '../../core/types';
import { formatNumber } from '../../core/utils/hash';
import { basename } from '../../core/utils/path';
import { copyWithFeedback } from '../../lib/clipboard';
import { safeFileName } from '../../lib/export';
import { useAppStore } from '../../state/store';
import { notify } from '../../state/toast';
import { Icon } from '../icons';
import { SeverityChip } from '../SeverityChip';
import { CouplingQuadrant } from './CouplingQuadrant';
import '../../styles/overview-brief.css';

/** 风险分布里每层最多画多少个文件方块；超过就改用比例条。 */
const MAX_SQUARES = 48;
const SEVERITY_RANK: Record<Severity, number> = { blocker: 0, warning: 1, missing: 2 };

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

const irisMarks = Array.from({ length: 48 }, (_, index) => (
  <path key={index} d={index % 4 === 0 ? 'M100 7v6' : 'M100 7v2.5'} transform={`rotate(${index * 7.5} 100 100)`} />
));

/** pendingDim：证据还没到的那一维（如供应链核验中），用虚线环占位，不画出一个看起来有效的分值。 */
function HealthIris({ snapshot, pendingDim }: { snapshot: HealthSnapshot | null; pendingDim: 'supply' | null }) {
  return <div className="brief-iris">
    <svg viewBox="0 0 200 200" aria-hidden="true">
      <g className="iris-marks">{irisMarks}</g>
      {HEALTH_DIMENSION_ORDER.map((dim, i) => {
        const radius = 80 - i * 5;
        return <g key={dim} transform="rotate(-90 100 100)">
          <circle className="iris-guide" cx="100" cy="100" r={radius} />
          {snapshot && dim !== pendingDim && <circle className="iris-score" cx="100" cy="100" r={radius} pathLength={100}
            strokeDasharray={`${snapshot.dimensions[dim]} 100`} />}
          {snapshot && dim === pendingDim && <circle className="iris-pending" cx="100" cy="100" r={radius} pathLength={100} />}
        </g>;
      })}
    </svg>
    <div><strong>{snapshot?.readiness ?? '—'}</strong><span>{snapshot && incompleteParse(snapshot.parseCoverage, snapshot.files) ? '范围分 / 100' : '就绪分 / 100'}</span></div>
  </div>;
}

export function OverviewView() {
  const source = useAppStore((state) => state.source);
  const files = useAppStore((state) => state.files);
  const parsed = useAppStore((state) => state.parsed);
  const graph = useAppStore((state) => state.graph);
  const findings = useAppStore((state) => state.findings);
  const healthSnapshot = useAppStore((state) => state.healthSnapshot);
  const healthDiff = useAppStore((state) => state.healthDiff);
  const repairSession = useAppStore((state) => state.repairSession);
  const supplyStats = useAppStore((state) => state.supplyStats);
  const supplyStatus = useAppStore((state) => state.supplyStatus);
  const desktop = useAppStore((state) => state.desktop);
  const setView = useAppStore((state) => state.setView);
  const setOverlay = useAppStore((state) => state.setOverlay);
  const openSimulation = useAppStore((state) => state.openSimulation);
  const openSource = useAppStore((state) => state.openSource);
  const focusFinding = useAppStore((state) => state.focusFinding);
  const setWatching = useAppStore((state) => state.setWatching);
  const refreshDesktopProject = useAppStore((state) => state.refreshDesktopProject);

  const focusNode = useAppStore((state) => state.focusNode);
  const dependencies = useAppStore((state) => state.dependencies);
  const rulePreset = useAppStore((state) => state.rulePreset);
  const priorities = selectMeasuredPriorities(findings, graph, files);
  const coverage = useMemo(() => collectParseCoverage(files, parsed), [files, parsed]);
  const partial = incompleteParse(coverage, files.length);

  // 健康快照要等异步的供应链核验之后才落盘。等待期间先用端侧已有的结果给出明确标注的预览，
  // 不写入快照、不进历史；供应链那一维标为「核验中」，不画出一个看起来有效的分值。
  const preview = useMemo(() => {
    if (healthSnapshot || files.length === 0) return null;
    return computeHealthSnapshot({
      label: source?.label ?? '未命名项目',
      files,
      graph,
      findings,
      parseCoverage: coverage,
      dependencies,
      supplyDegraded: false,
      preset: rulePreset,
    });
  }, [healthSnapshot, source?.label, files, graph, findings, coverage, dependencies, rulePreset]);
  const shown = healthSnapshot ?? preview;
  // 仅当项目确实声明了依赖且核验还在进行时，供应链一维才算未定。
  const supplyPending = healthSnapshot === null && supplyStatus === 'loading' && dependencies.length > 0;
  const passport = useMemo(() => (shown ? buildHealthPassport(shown) : null), [shown]);
  const layers = useMemo(() => {
    const byPath = new Map(graph.nodes.filter((node) => node.kind === 'file').map((node) => [node.path, node.layer]));
    const worst = new Map<string, Severity>();
    for (const { finding } of priorities) {
      const current = worst.get(finding.file);
      if (!current || SEVERITY_RANK[finding.severity] < SEVERITY_RANK[current]) worst.set(finding.file, finding.severity);
    }
    return LAYER_ORDER.map((layer: LayerId) => {
      const fileNodes = graph.nodes.filter((node) => node.kind === 'file' && node.layer === layer);
      const riskyFiles = fileNodes.filter((node) => worst.has(node.path)).length;
      // 有风险的文件排在前面：方块没有空间含义，排在一起才数得清。
      const squares = fileNodes
        .map((node) => ({ path: node.path, severity: worst.get(node.path) ?? null }))
        .sort(
          (a, b) =>
            (a.severity ? SEVERITY_RANK[a.severity] : 9) - (b.severity ? SEVERITY_RANK[b.severity] : 9) ||
            a.path.localeCompare(b.path),
        )
        .slice(0, MAX_SQUARES);
      return {
        layer,
        risks: priorities.filter(({ finding }) => byPath.get(finding.file) === layer),
        firstFile: fileNodes[0]?.path,
        squares,
        total: fileNodes.length,
        riskyFiles,
      };
    });
  }, [graph.nodes, priorities]);

  const blockers = priorities.filter(({ finding }) => finding.severity === 'blocker').length;
  const warnings = priorities.filter(({ finding }) => finding.severity === 'warning').length;
  const [layerView, setLayerView] = useState<'squares' | 'quadrant'>('squares');
  const stackComposition = useMemo(() => computeStackComposition(files), [files]);
  const topCycleBreak = useMemo(() => recommendCycleBreaks(graph)[0] ?? null, [graph]);
  const onboarding = useMemo(
    () =>
      buildOnboardingBrief({
        label: source?.label ?? '未命名项目',
        files,
        parsed,
        graph,
        dependencies,
        findings,
      }),
    [source?.label, files, parsed, graph, dependencies, findings],
  );
  const exportOnboarding = () => {
    const md = renderOnboardingMarkdown(onboarding);
    downloadText(`${safeFileName(source?.label ?? 'vibelens')}-ARCHITECTURE.md`, md);
    notify('已生成架构导读说明书 ARCHITECTURE.md 并请求下载', { key: 'onboarding-md', tone: 'ok' });
  };
  const copyOnboarding = () => {
    const md = renderOnboardingMarkdown(onboarding);
    void copyWithFeedback(md, '已复制架构导读 Markdown，可直接粘贴给 TRAE 作为项目上下文');
  };
  const lead = priorities[0];
  const queue = priorities.slice(repairSession ? 0 : 1, repairSession ? 4 : 5);
  const openFinding = (id: string, view: 'risks' | 'architecture') => {
    focusFinding(id, { keepTab: view === 'risks' });
    setView(view);
  };
  const supply = supplyStatus === 'ready' ? '供应链已核验' : supplyStatus === 'loading' ? '正在核验供应链' :
    supplyStatus === 'offline' ? '使用离线供应链证据' : '供应链待核验';

  return (
    <div className="overview overview-brief">
      <header className="brief-head">
        <h1>{source?.label ?? '未命名项目'}</h1>
        <div className="brief-context"><span>{formatNumber(files.length)} 个文件</span><span>{formatNumber(graph.edges.length)} 条依赖</span>
          {healthSnapshot && <time dateTime={healthSnapshot.capturedAt}>扫描于 {formatTime(healthSnapshot.capturedAt)}</time>}
        </div>
      </header>

      {stackComposition.length > 0 && (
        <section className="brief-stack" aria-label="代码技术栈构成">
          <div className="brief-stack-bar" aria-hidden="true">
            {stackComposition.map((slice) => (
              <i
                key={slice.id}
                className={`tone-${slice.tone}`}
                style={{ flexGrow: slice.loc }}
                title={`${slice.label}：${slice.percent}%（${slice.files} 文件 / ${formatNumber(slice.loc)} 行）`}
              />
            ))}
          </div>
          <ul className="brief-stack-legend">
            {stackComposition.slice(0, 5).map((slice) => (
              <li key={slice.id}>
                <i className={`tone-${slice.tone}`} aria-hidden="true" />
                <span>{slice.label}</span>
                <b className="mono">{slice.percent}%</b>
                <small className="mono">
                  {slice.files} 文件 · {formatNumber(slice.loc)} 行
                </small>
              </li>
            ))}
          </ul>
        </section>
      )}

      {partial && <section className="brief-coverage" aria-label="解析覆盖情况">
        <h2>检查范围不完整</h2>
        <p>{describeParseCoverage(coverage, files.length)}。当前分数仅反映已执行的规则检查。</p>
        {(coverage.unavailable.length > 0 || coverage.recovered.length > 0) && <details>
          <summary>查看文件与解析原因</summary>
          <ul>{[...coverage.unavailable, ...coverage.recovered].map(path => {
            const file = parsed.find(item => item.path === path);
            return <li key={path}><button className="text-btn" onClick={() => openSource(path)}>{path}</button>
              <span>{file?.parseStatus === 'recovered' ? '部分结构可用' : '结构解析失败'} · {file?.parseError ?? '解析器未返回此文件'}</span></li>;
          })}</ul>
        </details>}
      </section>}
      <div className="brief-spread">
        <section className="brief-health" aria-label="项目健康">
          <div className="brief-health-main">
            <HealthIris snapshot={shown} pendingDim={supplyPending ? 'supply' : null} />
            <div className="brief-verdict">
              <p>{partial ? '已检查范围的规则评分' : '发布就绪度'}{healthSnapshot === null && shown && <span className="brief-preview-tag">端侧预览</span>}</p>
              <h2>{passport?.verdictLabel ?? '等待分析结果'}</h2>
              <span>
                {shown
                  ? `${blockers} 项阻断 · ${warnings} 项警示${supplyPending ? ' · 供应链核验中' : ''}`
                  : supply}
              </span>
              <button className="brief-dark-btn" type="button" onClick={() => setOverlay('health')}>评分依据 <Icon name="arrowRight" size={14}/></button>
            </div>
          </div>
          <div className="brief-dimensions">
            {HEALTH_DIMENSION_ORDER.map((dim) => {
              // 未定的那一维不显示数字：给出一个占位，避免把「尚未核验」读成满分。
              const value = shown && !(dim === 'supply' && supplyPending) ? shown.dimensions[dim] : null;
              return <div key={dim}>
                <span>{HEALTH_DIMENSION_LABEL[dim]}</span><b>{value ?? (shown ? '核验中' : '—')}</b>
                <span className="brief-track" aria-hidden="true"><i style={{ width: `${value ?? 0}%` }} /></span>
              </div>;
            })}
          </div>
        </section>
        <section className="brief-lead">
          <h2><Icon name={repairSession ? 'repair' : 'locate'} />{repairSession ? '进行中的修复' : '首要关注'}</h2>
          {repairSession ? <>
            <h3>{repairSession.verification?.status === 'pass' ? '修复契约已通过复检' : '继续当前修复契约'}</h3>
            <p>{repairSession.verification?.reasons[0] ?? '修复后重新接入同一项目，即可核验靶点与冻结文件。'}</p>
            <button className="btn primary" type="button" onClick={() => setView('repair')}>查看修复契约 <Icon name="arrowRight" size={14}/></button>
          </> : lead ? <>
            <div className="brief-lead-title"><SeverityChip severity={lead.finding.severity} /><h3>{lead.finding.title}</h3></div>
            <p className="brief-path">{lead.finding.file}:{lead.finding.line}</p>
            <p>影响 {lead.blast.metrics.affectedFiles} 个文件{lead.entryReachable ? '，可追溯至应用入口' : ''}。修复契约将限定 {lead.blast.surgicalTargets.length} 个修改靶点。</p>
            <div className="brief-buttons">
              <button className="btn primary" type="button" onClick={() => openFinding(lead.finding.id, 'risks')}>查看证据 <Icon name="arrowRight" size={14}/></button>
              <button className="btn" type="button" onClick={() => openFinding(lead.finding.id, 'architecture')}><Icon name="architecture" size={14}/> 定位架构</button>
            </div>
            <details className="brief-reasons"><summary>为什么优先处理</summary>
              <ul>{lead.reasons.map((reason) => <li key={reason.label}><b>{reason.label}</b> {reason.evidence}<span>{reason.points > 0 ? '+' : ''}{reason.points}</span></li>)}</ul>
            </details>
          </> : <>
            <h3>{partial ? '已检查范围内未命中规则' : '当前规则未发现风险'}</h3><p>在发射台查看各项上线检查的真实证据。</p>
            <button className="btn primary" type="button" onClick={() => setView('launch')}>检查上线条件 <Icon name="arrowRight" size={14}/></button>
          </>}
        </section>
      </div>

      <div className="brief-columns">
        <section className="brief-queue">
          <header className="brief-section-head"><h2>处理队列</h2><button className="text-btn" type="button" onClick={() => setView('risks')}>全部风险 <Icon name="arrowRight" size={14}/></button></header>
          {queue.length ? <ul>{queue.map(({ finding, blast }) => <li key={finding.id}>
            <button type="button" onClick={() => openFinding(finding.id, 'risks')}>
              <SeverityChip severity={finding.severity}/><span className="brief-finding"><b>{finding.title}</b><small>{finding.file}:{finding.line}</small></span>
              <span className="brief-impact">影响 {blast.metrics.affectedFiles} 个文件</span><Icon name="arrowRight" size={14}/>
            </button>
          </li>)}</ul> : <p className="empty-line">{lead ? '本次扫描只有一条发现。' : '当前没有待处理风险。'}</p>}
          <details className="brief-supply"><summary>{supply}</summary>
            <p>{supplyStats ? `本地缓存 ${supplyStats.cached} 项，网络查询 ${supplyStats.network} 项。` : '尚无本轮核验计数。'}
              {healthSnapshot && ` 快照中记录了 ${healthSnapshot.riskyPackages.length} 个风险包。`}</p>
          </details>
        </section>
        <section className="brief-layers">
          <header className="brief-section-head">
            <div className="brief-layer-head-left">
              <h2>风险分布</h2>
              <div className="brief-seg" role="group" aria-label="风险分布视图">
                <button
                  type="button"
                  className={layerView === 'squares' ? 'on' : ''}
                  aria-pressed={layerView === 'squares'}
                  onClick={() => setLayerView('squares')}
                >
                  分层方块
                </button>
                <button
                  type="button"
                  className={layerView === 'quadrant' ? 'on' : ''}
                  aria-pressed={layerView === 'quadrant'}
                  onClick={() => setLayerView('quadrant')}
                >
                  耦合象限
                </button>
              </div>
            </div>
            <button className="text-btn" type="button" onClick={() => setView('architecture')}>架构探索 <Icon name="arrowRight" size={14}/></button>
          </header>
          {layerView === 'quadrant' ? (
            <CouplingQuadrant
              graph={graph}
              findings={findings}
              onSelectFile={(path) => {
                focusNode(path);
                setView('architecture');
              }}
            />
          ) : (
            <>
              <div className="brief-layer-labels"><span>架构层</span><span>每个方块是一个文件，颜色是它最严重的风险</span></div>
              {layers.map(({ layer, risks, firstFile, squares, total, riskyFiles }) => <button className="brief-layer" key={layer} type="button"
                disabled={!risks.length && !firstFile}
                title={`${LAYER_LABEL[layer]}：${risks.length} 条风险，分布在 ${riskyFiles} 个文件（共 ${total} 个文件）${risks.length ? `。点击定位：${risks[0].finding.file}` : ''}`}
                onClick={() => {
                  if (risks.length) openFinding(risks[0].finding.id, 'architecture');
                  else if (firstFile) { focusNode(firstFile); setView('architecture'); }
                }}>
                <span>{LAYER_LABEL[layer]}</span>
                {total <= MAX_SQUARES
                  ? <span className={`brief-squares${total > 24 ? ' dense' : ''}`} aria-hidden="true">
                      {squares.map((square) => <i key={square.path} className={square.severity ? `has ${square.severity}` : ''} />)}
                    </span>
                  : <span className="brief-track" aria-hidden="true"><i style={{ width: `${(100 * riskyFiles) / total}%` }} /></span>}
                <b>{risks.length} 风险 · {riskyFiles}/{total} 文件</b><Icon name="arrowRight" size={13}/>
              </button>)}
              <ul className="brief-legend" aria-label="方块图例">
                <li><i className="has blocker" />阻断</li>
                <li><i className="has warning" />警示</li>
                <li><i />无风险</li>
              </ul>
            </>
          )}
          <p className="brief-subnote">图中有 {graph.cycleComponentCount} 组循环，{graph.unresolved.length} 个未解析导入。</p>
          {topCycleBreak && (
            <div className="brief-cycle-action">
              <span>
                优先拆环：
                <code className="mono">
                  {basename(topCycleBreak.fromPath)}:{topCycleBreak.line} → {basename(topCycleBreak.toPath)}
                </code>
                （环 {topCycleBreak.cycleDelta}）
              </span>
              <button
                className="text-btn"
                type="button"
                onClick={() =>
                  openSimulation({
                    path: topCycleBreak.fromPath,
                    mode: 'remove-edge',
                    edgeId: topCycleBreak.edgeId,
                  })
                }
              >
                推演拆环 <Icon name="arrowRight" size={14} />
              </button>
            </div>
          )}
        </section>
      </div>
      <section className="brief-onboarding" aria-label="代码导读与接口清册">
        <header className="brief-section-head">
          <h2>代码导读与接口清册</h2>
          <div className="brief-onboarding-actions">
            <button className="text-btn" type="button" onClick={() => setOverlay('capsule')}>
              TRAE 上下文包
            </button>
            <button className="text-btn" type="button" onClick={copyOnboarding}>
              复制导读
            </button>
            <button className="text-btn" type="button" onClick={exportOnboarding}>
              导出 ARCHITECTURE.md
            </button>
          </div>
        </header>
        <div className="brief-onboarding-grid">
          <div className="brief-reading">
            <h3>推荐源码阅读顺序</h3>
            <ol>
              {onboarding.readingOrder.map((step, index) => (
                <li key={step.path}>
                  <button type="button" onClick={() => openSource(step.path)}>
                    <span className="brief-step-idx mono">{String(index + 1).padStart(2, '0')}</span>
                    <span className="brief-step-body">
                      <b className="mono">{step.path}</b>
                      <small>{step.role} · {step.reason}</small>
                    </span>
                    <Icon name="arrowRight" size={14} />
                  </button>
                </li>
              ))}
            </ol>
          </div>
          <div className="brief-surface">
            <h3>接口路由与外部端点</h3>
            {onboarding.routes.length > 0 || onboarding.endpoints.length > 0 ? (
              <ul>
                {onboarding.routes.slice(0, 5).map((route) => (
                  <li key={`r:${route.method}:${route.path}:${route.file}:${route.line}`}>
                    <button type="button" onClick={() => openSource(route.file, route.line)}>
                      <span className="brief-method mono">{route.method}</span>
                      <span className="brief-endpoint mono">{route.path}</span>
                      <small className="mono">{basename(route.file)}:{route.line}</small>
                    </button>
                  </li>
                ))}
                {onboarding.endpoints.slice(0, 4).map((ep) => (
                  <li key={`e:${ep.method}:${ep.url}:${ep.file}:${ep.line}`}>
                    <button type="button" onClick={() => openSource(ep.file, ep.line)}>
                      <span className="brief-method out mono">OUT</span>
                      <span className="brief-endpoint mono" title={ep.url}>{ep.url}</span>
                      <small className="mono">{basename(ep.file)}:{ep.line}</small>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="empty-line">当前扫描未检测到显式 HTTP 路由或外部 URL 端点。</p>
            )}
            <p className="brief-surface-meta">
              依赖生态：
              {onboarding.ecosystems.length > 0
                ? onboarding.ecosystems.map((item) => `${item.ecosystem} ×${item.count}`).join(' · ')
                : '无声明外部依赖'}
            </p>
          </div>
        </div>
      </section>

      <section className="brief-change">
        <Icon name="timeline" size={18}/><div><h2>最近变化</h2>
          {healthDiff ? <p>就绪分 {healthDiff.readinessDelta >= 0 ? '+' : ''}{healthDiff.readinessDelta}，新增 {healthDiff.newBlockers} 项阻断，清除 {healthDiff.clearedBlockers} 项阻断。</p>
            : <p>尚无可比较的历史快照。再次扫描同一项目后可查看变化。</p>}
        </div><button type="button" className="text-btn" onClick={() => setView('timeline')}>时间机器 <Icon name="arrowRight" size={14}/></button>
      </section>

      {desktop && (
        <section className="sentinel-strip">
          <div className="sentinel-main">
            <span className="view-kicker">实时监听</span>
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
