import { useEffect, useMemo, useRef, useState } from 'react';
import { buildFocusSubgraph } from '../core/graph/subgraph';
import { renderBlueprintSvg } from '../core/health/blueprint';
import type { ArchitectureNode, LayerId, Severity } from '../core/types';
import { LAYER_CODE, LAYER_LABEL, LAYER_ORDER } from '../core/types';
import { formatNumber } from '../core/utils/hash';
import { basename, truncateMiddle } from '../core/utils/path';
import { downloadPngFromSvg, downloadSvgFile, safeFileName } from '../lib/export';
import { useAppStore } from '../state/store';
import { EmptyWorkspace } from './EmptyWorkspace';

interface LayoutNode {
  node: ArchitectureNode;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Layout {
  nodes: LayoutNode[];
  byId: Map<string, LayoutNode>;
  contentHeight: number;
  colWidth: number;
  nodeWidth: number;
}

const NODE_HEIGHT = 32;
const NODE_GAP = 7;
const START_Y = 42;

function computeLayout(nodes: ArchitectureNode[], width: number): Layout {
  const colWidth = width / 4;
  // 窄屏下允许节点压缩到 64px，避免四列节点互相覆盖并被画布裁切。
  const nodeWidth = Math.max(width < 560 ? 64 : 120, colWidth - 24);
  const byLayer: Record<LayerId, ArchitectureNode[]> = { ui: [], logic: [], data: [], external: [] };
  for (const node of nodes) byLayer[node.layer].push(node);

  let maxCount = 1;
  const laidOut: LayoutNode[] = [];
  LAYER_ORDER.forEach((layer, column) => {
    const list = byLayer[layer];
    maxCount = Math.max(maxCount, list.length);
    list.forEach((node, index) => {
      laidOut.push({
        node,
        x: column * colWidth + 12,
        y: START_Y + index * (NODE_HEIGHT + NODE_GAP),
        w: nodeWidth,
        h: NODE_HEIGHT,
      });
    });
  });

  return {
    nodes: laidOut,
    byId: new Map(laidOut.map((item) => [item.node.id, item])),
    contentHeight: START_Y + maxCount * (NODE_HEIGHT + NODE_GAP) + 12,
    colWidth,
    nodeWidth,
  };
}

function edgePath(from: LayoutNode, to: LayoutNode): string {
  const x1 = from.x + from.w;
  const y1 = from.y + from.h / 2;
  const x2 = to.x;
  const y2 = to.y + to.h / 2;
  const forward = x2 >= x1;
  const offset = Math.max(26, Math.abs(x2 - x1) * 0.3);
  if (forward) {
    return `M ${x1} ${y1} C ${x1 + offset} ${y1}, ${x2 - offset} ${y2}, ${x2} ${y2}`;
  }
  return `M ${x1} ${y1} C ${x1 + offset} ${y1 - 36}, ${x2 - offset} ${y2 + 36}, ${x2} ${y2}`;
}

export function GraphView() {
  const graph = useAppStore((state) => state.graph);
  const findings = useAppStore((state) => state.findings);
  const phase = useAppStore((state) => state.phase);
  const progress = useAppStore((state) => state.progress);
  const error = useAppStore((state) => state.error);
  const diagnostics = useAppStore((state) => state.diagnostics);
  const selectedPath = useAppStore((state) => state.selectedPath);
  const blast = useAppStore((state) => state.blast);
  const supplyEvidence = useAppStore((state) => state.supplyEvidence);
  const semanticRoles = useAppStore((state) => state.semanticRoles);
  const focusNode = useAppStore((state) => state.focusNode);
  const focusPackage = useAppStore((state) => state.focusPackage);
  const setOverlay = useAppStore((state) => state.setOverlay);
  const dismissError = useAppStore((state) => state.dismissError);
  const dismissDiagnostics = useAppStore((state) => state.dismissDiagnostics);
  const source = useAppStore((state) => state.source);

  const stageRef = useRef<HTMLDivElement>(null);
  const panRef = useRef<{ startX: number; startY: number; baseX: number; baseY: number } | null>(null);
  const [size, setSize] = useState({ width: 900, height: 520 });
  const [showPackages, setShowPackages] = useState(true);
  const [exportOpen, setExportOpen] = useState(false);
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 });
  const [focusMode, setFocusMode] = useState(false);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      setSize({ width: Math.max(320, rect.width), height: Math.max(240, rect.height) });
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  const fileNodeCount = useMemo(() => graph.nodes.filter((node) => node.kind === 'file').length, [graph.nodes]);

  useEffect(() => {
    setView({ zoom: 1, x: 0, y: 0 });
    setFocusMode(fileNodeCount > 35);
  }, [graph, fileNodeCount]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'r' && event.key !== 'R') return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      setView({ zoom: 1, x: 0, y: 0 });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (event: WheelEvent) => {
      // 空态落地页覆盖在画布上：滚轮必须交给 landing-wrap 滚动，不能被子图缩放拦截。
      const target = event.target as HTMLElement | null;
      if (target?.closest('.landing-wrap')) return;
      if (stage.querySelector('.landing-wrap')) return;
      event.preventDefault();
      setView((current) => ({
        ...current,
        zoom: Math.min(1.9, Math.max(0.55, current.zoom * (event.deltaY < 0 ? 1.12 : 0.89))),
      }));
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, []);

  const focus = useMemo(() => buildFocusSubgraph(graph, findings), [graph, findings]);
  const bigRepo = fileNodeCount > 35;

  const visibleNodes = useMemo(
    () => (focusMode ? focus.nodes : graph.nodes).filter((node) => showPackages || node.kind === 'file'),
    [focus.nodes, graph.nodes, focusMode, showPackages],
  );
  const visibleEdges = useMemo(() => (focusMode ? focus.edges : graph.edges), [focus.edges, graph.edges, focusMode]);
  const filteredNodes = visibleNodes;
  const layout = useMemo(() => computeLayout(filteredNodes, size.width), [filteredNodes, size.width]);

  const layerCounts = useMemo(() => {
    const counts: Record<LayerId, number> = { ui: 0, logic: 0, data: 0, external: 0 };
    for (const node of filteredNodes) {
      if (node.kind === 'file') counts[node.layer] += 1;
    }
    return counts;
  }, [filteredNodes]);

  const riskByFile = useMemo(() => {
    const map = new Map<string, Record<Severity, number>>();
    for (const finding of findings) {
      const current = map.get(finding.file) ?? { blocker: 0, warning: 0, missing: 0 };
      current[finding.severity] += 1;
      map.set(finding.file, current);
    }
    return map;
  }, [findings]);

  const evidenceByPackage = useMemo(() => {
    const map = new Map<string, (typeof supplyEvidence)[string]>();
    for (const evidence of Object.values(supplyEvidence)) map.set(evidence.packageName, evidence);
    return map;
  }, [supplyEvidence]);

  const involvedPaths = useMemo(() => {
    if (!blast) return new Set<string>();
    return new Set<string>([
      blast.targetPath,
      ...blast.directImporters,
      ...blast.transitiveImporters,
      ...blast.directDeps,
      ...blast.transitiveDeps,
      ...blast.sharedLiteralFiles,
      ...blast.surgicalTargets.map((target) => target.path),
      ...blast.frozenWhitelist.map((item) => item.path),
    ]);
  }, [blast]);

  const involvedIds = useMemo(() => {
    const ids = new Set<string>();
    if (!blast) return ids;
    if (blast.targetKind === 'package' && blast.packageName) ids.add(`pkg:${blast.packageName}`);
    for (const path of involvedPaths) ids.add(`file:${path}`);
    for (const edge of graph.edges) {
      if (ids.has(edge.from) && edge.to.startsWith('pkg:')) ids.add(edge.to);
    }
    return ids;
  }, [blast, involvedPaths, graph.edges]);

  const surgicalSet = useMemo(
    () => new Set((blast?.surgicalTargets ?? []).map((target) => target.path)),
    [blast],
  );
  const frozenSet = useMemo(
    () => new Set((blast?.frozenWhitelist ?? []).map((item) => item.path)),
    [blast],
  );

  // 大仓库风险子图最多 48 个文件 + 相关包节点，允许缩到 0.24 保证 720p 也能一眼看全。
  const fitScale = Math.min(1, Math.max(0.24, (size.height - 54) / Math.max(1, layout.contentHeight)));
  const scale = fitScale * view.zoom;
  const translateX = (size.width - size.width * scale) / 2 + view.x;
  const translateY = 10 + view.y;

  useEffect(() => {
    const targetId = selectedPath
      ? `file:${selectedPath}`
      : blast?.targetKind === 'package' && blast.packageName
        ? `pkg:${blast.packageName}`
        : null;
    if (!targetId) return;
    const item = layout.byId.get(targetId);
    if (!item) return;
    setView((current) => {
      const nextScale = fitScale * current.zoom;
      return {
        ...current,
        x: nextScale * (size.width / 2 - item.x - item.w / 2),
        y: size.height / 2 - 10 - nextScale * (item.y + item.h / 2),
      };
    });
  }, [selectedPath, blast, layout, fitScale, size.width, size.height]);

  const selectedNode = selectedPath
    ? graph.nodes.find((node) => node.kind === 'file' && node.path === selectedPath) ?? null
    : null;

  const loading = phase === 'ingesting' || phase === 'parsing';
  const percent = progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 6;

  const fileClass = (node: ArchitectureNode): string => {
    if (!blast) return 'node';
    if (node.path === blast.targetPath) return 'node target';
    if (surgicalSet.has(node.path)) return 'node surgical';
    if (frozenSet.has(node.path)) return 'node frozen';
    if (involvedPaths.has(node.path)) return 'node impacted';
    return 'node dim';
  };

  const exportBlueprint = async (kind: 'svg' | 'png') => {
    try {
      const svg = renderBlueprintSvg({ label: source?.label ?? '未命名项目', graph });
      const name = `${safeFileName(source?.label ?? 'vibelens')}-blueprint`;
      if (kind === 'svg') downloadSvgFile(`${name}.svg`, svg);
      else await downloadPngFromSvg(`${name}@2x.png`, svg, 2);
      setExportOpen(false);
    } catch (caught) {
      setExportOpen(false);
      const message = caught instanceof Error ? caught.message : '未知错误';
      useAppStore.setState({
        diagnostics: [...useAppStore.getState().diagnostics, `蓝图导出失败：${message}`],
      });
    }
  };

  return (
    <>
      {graph.nodes.length > 0 && (
      <div className="canvas-toolbar">
        <div className="layer-legend">
          {LAYER_ORDER.map((layer) => (
            <div
              className="layer-legend-item"
              key={layer}
              title={`${LAYER_LABEL[layer]} · ${graph.layerStats[layer].loc} 行${
                focusMode ? ' · 当前为风险子图计数' : ''
              }`}
            >
              <span className={`swatch ${layer}`} />
              <span className="legend-label">{LAYER_LABEL[layer]}</span>
              <span className="count">{formatNumber(layerCounts[layer])}</span>
              {visibleNodes.some((node) => node.kind === 'package' && node.layer === layer) && (
                <span className="count">
                  +{visibleNodes.filter((node) => node.kind === 'package' && node.layer === layer).length}P
                </span>
              )}
            </div>
          ))}
          {focusMode && focus.hiddenFiles > 0 && (
            <span className="focus-note" title="当前仅渲染风险、核心与 1 跳邻接节点；切换为全量蓝图可查看全部">
              已收敛 {focus.hiddenFiles} 个文件
            </span>
          )}
        </div>
        <div className="canvas-tools">
          {bigRepo && (
            <button
              className={`tool-btn ${focusMode ? 'on' : ''}`}
              type="button"
              aria-pressed={focusMode}
              title={
                focusMode
                  ? `当前：风险与高耦合核心子图（隐藏 ${focus.hiddenFiles} 个文件）· 点击切换全量蓝图`
                  : `当前：全量蓝图 ${fileNodeCount} 个文件 · 点击收敛为风险子图`
              }
              onClick={() => setFocusMode((value) => !value)}
            >
              {focusMode ? '风险子图' : '全量蓝图'}
            </button>
          )}
          <button
            className={`tool-btn ${showPackages ? 'on' : ''}`}
            type="button"
            aria-pressed={showPackages}
            title="显示 / 隐藏外部依赖包节点"
            onClick={() => setShowPackages((value) => !value)}
          >
            依赖
          </button>
          <div className="blueprint-export">
            <button
              className={`tool-btn icon ${exportOpen ? 'on' : ''}`}
              type="button"
              aria-haspopup="menu"
              aria-expanded={exportOpen}
              title="导出干净架构蓝图"
              onClick={() => setExportOpen((value) => !value)}
            >
              蓝图
            </button>
            {exportOpen && (
              <div className="blueprint-menu" role="menu">
                <button type="button" role="menuitem" onClick={() => void exportBlueprint('svg')}>
                  下载 SVG
                </button>
                <button type="button" role="menuitem" onClick={() => void exportBlueprint('png')}>
                  下载 PNG 2x
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
      )}

      {error && (
        <div className="banner error">
          <span className="stamp blocker">ERROR</span>
          <span className="banner-text">{error}</span>
          <button className="banner-close" type="button" onClick={dismissError}>
            关闭
          </button>
        </div>
      )}
      {diagnostics.length > 0 && (
        <div className="banner diag">
          <span className="banner-text">{diagnostics.join(' · ')}</span>
          <button className="banner-close" type="button" onClick={dismissDiagnostics}>
            关闭
          </button>
        </div>
      )}

      <div className="graph-stage" ref={stageRef}>
        <div className="stage-frame" aria-hidden="true">
          <i className="corner tl" />
          <i className="corner tr" />
          <i className="corner bl" />
          <i className="corner br" />
          <span className="stage-label">VL · LAYER 0 · {formatNumber(visibleNodes.length)} NODES</span>
        </div>
        {phase === 'ready' && graph.nodes.length > 0 && (
          <div
            className="scan-sweep"
            key={`${source?.label ?? 'scan'}-${graph.nodes.length}-${graph.edges.length}`}
            aria-hidden="true"
          />
        )}
        {graph.nodes.length > 0 && (
          <div className="canvas-zoom" role="group" aria-label="画布缩放">
            <button
              className="tool-btn"
              type="button"
              aria-label="缩小"
              onClick={() => setView((current) => ({ ...current, zoom: Math.max(0.55, current.zoom / 1.14) }))}
            >
              −
            </button>
            <span className="zoom-readout">{Math.round(view.zoom * 100)}%</span>
            <button
              className="tool-btn"
              type="button"
              aria-label="放大"
              onClick={() => setView((current) => ({ ...current, zoom: Math.min(1.9, current.zoom * 1.14) }))}
            >
              +
            </button>
            <button className="tool-btn" type="button" onClick={() => setView({ zoom: 1, x: 0, y: 0 })}>
              FIT
            </button>
          </div>
        )}
        <svg
          className={`graph-svg${blast ? ' focusing' : ''}`}
          width={size.width}
          height={size.height}
          role="group"
          aria-label="四层架构依赖图"
        >
          <defs>
            <marker id="arrow" viewBox="0 0 6 6" refX="5.4" refY="3" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M0,0 L6,3 L0,6 Z" fill="var(--line-strong)" />
            </marker>
            <marker id="arrow-hot" viewBox="0 0 6 6" refX="5.4" refY="3" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M0,0 L6,3 L0,6 Z" fill="var(--seal-warn)" />
            </marker>
          </defs>

          <rect
            className="graph-bg"
            width="100%"
            height="100%"
            fill="transparent"
            onPointerDown={(event) => {
              panRef.current = {
                startX: event.clientX,
                startY: event.clientY,
                baseX: view.x,
                baseY: view.y,
              };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              const pan = panRef.current;
              if (!pan) return;
              setView((current) => ({
                ...current,
                x: pan.baseX + (event.clientX - pan.startX),
                y: pan.baseY + (event.clientY - pan.startY),
              }));
            }}
            onPointerUp={() => {
              panRef.current = null;
            }}
            onPointerCancel={() => {
              panRef.current = null;
            }}
          />

          <g transform={`translate(${translateX} ${translateY}) scale(${scale})`}>
            {LAYER_ORDER.map((layer, column) => {
              const headerX = column * layout.colWidth + 12;
              return (
                <g key={layer} transform={`translate(${headerX} 0)`}>
                  <text className="layer-head-index" y="14">{`0${column + 1}`}</text>
                  <text className="layer-head-name" x="17" y="14">
                    {LAYER_LABEL[layer]}
                  </text>
                  <text className="layer-head-count" x={layout.nodeWidth} y="14" textAnchor="end">
                    {layerCounts[layer]}
                  </text>
                  <line className="layer-head-line" x1="0" y1="22" x2={layout.nodeWidth} y2="22" />
                </g>
              );
            })}
            {[1, 2, 3].map((column) => (
              <line
                key={`rule-${column}`}
                className="column-rule"
                x1={column * layout.colWidth}
                y1="26"
                x2={column * layout.colWidth}
                y2={Math.max(30, layout.contentHeight - 10)}
              />
            ))}

            {visibleEdges.map((edge) => {
              const from = layout.byId.get(edge.from);
              const to = layout.byId.get(edge.to);
              if (!from || !to) return null;
              let className = 'edge';
              if (edge.kind === 'package') className += ' package';
              let hot = false;
              if (blast) {
                hot =
                  edge.from === `file:${blast.targetPath}` ||
                  edge.to === `file:${blast.targetPath}` ||
                  (blast.targetKind === 'package' && edge.to === `pkg:${blast.packageName}`);
                if (hot) className += ' hot';
                else if (involvedIds.has(edge.from) || involvedIds.has(edge.to)) className += ' related';
                else className += ' dim';
              }
              return (
                <path
                  key={edge.id}
                  className={className}
                  d={edgePath(from, to)}
                  markerEnd={hot ? 'url(#arrow-hot)' : 'url(#arrow)'}
                />
              );
            })}

            {layout.nodes.map(({ node, x, y, w, h }) => {
              const isFile = node.kind === 'file';
              const packageEvidence = isFile ? undefined : evidenceByPackage.get(node.path);
              let className = isFile ? fileClass(node) : 'node package';
              if (!isFile) {
                if (blast?.targetKind === 'package' && node.path === blast.packageName) className += ' target';
                if (packageEvidence?.risk === 'blocker') className += ' package-risk-blocker';
                else if (packageEvidence?.risk === 'warning') className += ' package-risk-warning';
                if (blast && !involvedIds.has(node.id)) className += ' dim';
              }
              const risk = isFile ? riskByFile.get(node.path) : undefined;
              const severities = risk
                ? (['blocker', 'warning', 'missing'] as Severity[]).filter((severity) => risk[severity] > 0)
                : [];
              const semanticRole = isFile ? semanticRoles[node.path] : undefined;
              const nameLimit = Math.max(10, Math.min(34, Math.floor((w - 18) / 5.6)));
              const label = node.kind === 'package' ? node.path : truncateMiddle(basename(node.path), nameLimit);
              const meta =
                node.kind === 'package'
                  ? `${node.packageInfo?.ecosystem === 'PyPI' ? 'PYPI' : node.packageInfo ? 'NPM' : 'PKG'} · IN ${node.fanIn}`
                  : `${LAYER_CODE[node.layer]} · ${node.loc}L · IN ${node.fanIn} OUT ${node.fanOut}`;
              const title = [
                node.path,
                node.layerReason,
                semanticRole ? `AI 语义：${semanticRole}` : '',
                packageEvidence
                  ? `${packageEvidence.ecosystem} ${packageEvidence.packageName}@${packageEvidence.resolvedVersion ?? packageEvidence.requestedVersion ?? 'unknown'}\n${packageEvidence.reasons.join('；') || '核验正常'}`
                  : '',
                `LOC ${node.loc} · IN ${node.fanIn} · OUT ${node.fanOut}`,
              ]
                .filter(Boolean)
                .join('\n');
              return (
                <g
                  key={node.id}
                  className={className}
                  transform={`translate(${x} ${y})`}
                  role="button"
                  tabIndex={0}
                  aria-label={
                    isFile
                      ? `${node.path}，${LAYER_LABEL[node.layer]}${semanticRole ? `，${semanticRole}` : ''}`
                      : `${node.path} 外部包${packageEvidence ? `，${packageEvidence.reasons.join('；')}` : ''}`
                  }
                  onClick={() => (isFile ? focusNode(node.path) : focusPackage(node.path))}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      if (isFile) focusNode(node.path);
                      else focusPackage(node.path);
                    }
                  }}
                >
                  <title>{title}</title>
                  <rect className="node-box" width={w} height={h} rx="2" />
                  <rect className={`node-layer layer-${node.layer}`} width="3" height={h} />
                  <text className="node-name" x="9" y="13">
                    {label}
                  </text>
                  <text className="node-meta" x="9" y="24">
                    {meta}
                  </text>
                  {severities.map((severity, index) => (
                    <rect
                      key={severity}
                      className={`risk-dot ${severity}`}
                      x={w - 9 - index * 5}
                      y={6}
                      width="3.4"
                      height="3.4"
                    />
                  ))}
                  {!isFile && packageEvidence && packageEvidence.risk !== 'ok' && packageEvidence.risk !== 'unknown' && (
                    <rect
                      className={`risk-dot ${packageEvidence.risk === 'blocker' ? 'blocker' : 'warning'}`}
                      x={w - 9}
                      y={6}
                      width="3.4"
                      height="3.4"
                    />
                  )}
                  {semanticRole && (
                    <line className="semantic-mark" x1="6" y1={h - 3} x2={w - 6} y2={h - 3} />
                  )}
                </g>
              );
            })}
          </g>
        </svg>

        {graph.nodes.length === 0 && !loading && <EmptyWorkspace />}

        {loading && (
          <div className="loading-overlay">
            <div className="loading-box">
              <div className="loading-title">
                <span>{progress?.label ?? '端侧处理中'}</span>
                <span>
                  {progress && progress.total > 0 ? `${progress.done}/${progress.total}` : '—'}
                </span>
              </div>
              <div className="progress-track">
                <div className="progress-fill" style={{ width: `${percent}%` }} />
              </div>
              <div className="loading-note">AST 解析在 Web Worker 内执行，源码不离开本机</div>
            </div>
          </div>
        )}
      </div>

      <div className="canvas-foot">
        {selectedNode ? (
          <>
            <span className="path" title={selectedNode.path}>
              {selectedNode.path}
            </span>
            <span className="sep">/</span>
            <span>{LAYER_LABEL[selectedNode.layer]}</span>
            <span className="mono">{formatNumber(selectedNode.loc)} 行</span>
            <span className="mono">
              IN {selectedNode.fanIn} OUT {selectedNode.fanOut}
            </span>
            {semanticRoles[selectedNode.path] && (
              <span className="semantic-note" title={semanticRoles[selectedNode.path]}>
                AI · {semanticRoles[selectedNode.path]}
              </span>
            )}
            {blast && <span className="mono">IMPACT {blast.score}</span>}
            <button className="btn tiny foot-source" type="button" onClick={() => setOverlay('source')}>
              源码
            </button>
          </>
        ) : blast?.targetKind === 'package' && blast.packageName ? (
          <>
            <span className="path" title={`pkg:${blast.ecosystem}:${blast.packageName}`}>
              pkg:{blast.ecosystem}:{blast.packageName}
            </span>
            <span className="sep">/</span>
            <span className="mono">{blast.directImporters.length} 个直接 import</span>
            <span className="mono">{blast.metrics.affectedFiles} 个波及文件</span>
            <span className="mono">IMPACT {blast.score}</span>
          </>
        ) : (
          <span>点击任意节点或缺陷，实时计算变更冲击波</span>
        )}
        <span className="hint">
          <span className="kbd">R</span> 重置 · 滚轮缩放 · 拖拽平移
        </span>
      </div>
    </>
  );
}
