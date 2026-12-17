import { useCallback, useEffect, useMemo, useState } from 'react';
import { recommendCycleBreaks } from '../core/graph/cycleBreak';
import { renderMermaidGraph } from '../core/graph/mermaid';
import { buildFocusSubgraph } from '../core/graph/subgraph';
import { traceDependencies, traceRoute } from '../core/graph/trace';
import type { TraceDepth, TraceDirection } from '../core/graph/trace';
import { renderBlueprintSvg } from '../core/health/blueprint';
import type { ArchitectureNode, LayerId, Severity } from '../core/types';
import { copyWithFeedback } from '../lib/clipboard';
import { downloadPngFromSvg, downloadSvgFile, safeFileName } from '../lib/export';
import { useAppStore } from '../state/store';
import { EmptyWorkspace } from './EmptyWorkspace';
import { DependencyMatrixView } from './graph/DependencyMatrixView';
import { GraphScene } from './graph/GraphScene';
import { GraphToolbar, type ArchitectureMode, type GraphScope } from './graph/GraphToolbar';
import { computeLayout, NODE_HEIGHT } from './graph/layout';
import { MAX_ZOOM, MIN_ZOOM, useAutoCenter, useCanvasView } from './graph/useCanvasView';
import { adjacentNode, type ArrowDirection } from './workspace/graphNavigation';
import '../styles/architecture-explorer.css';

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
  const openSimulation = useAppStore((state) => state.openSimulation);
  const openSource = useAppStore((state) => state.openSource);
  const setOverlay = useAppStore((state) => state.setOverlay);
  const setWorkspaceView = useAppStore((state) => state.setView);
  const focusFinding = useAppStore((state) => state.focusFinding);
  const dismissError = useAppStore((state) => state.dismissError);
  const dismissDiagnostics = useAppStore((state) => state.dismissDiagnostics);
  const source = useAppStore((state) => state.source);

  const [showPackages, setShowPackages] = useState(true);
  const [viewMode, setViewMode] = useState<ArchitectureMode>('graph');
  const [scope, setScope] = useState<GraphScope>('all');
  const [query, setQuery] = useState('');
  const [layerFilter, setLayerFilter] = useState<LayerId | 'all'>('all');
  const [direction, setDirection] = useState<TraceDirection>('upstream');
  const [depth, setDepth] = useState<TraceDepth>('all');
  const [destination, setDestination] = useState('');
  const [keyboardNode, setKeyboardNode] = useState('');

  const { stageRef, size, view, setView, resetView, panHandlers, translateX, translateY, centerOn } = useCanvasView(
    graph.nodes.length,
  );

  const fileNodeCount = useMemo(() => graph.nodes.filter((node) => node.kind === 'file').length, [graph.nodes]);

  useEffect(() => {
    resetView();
    setScope(fileNodeCount > 35 ? 'risks' : 'all');
    setQuery('');
    setLayerFilter('all');
    setDestination('');
  }, [graph, fileNodeCount, resetView]);

  const focus = useMemo(() => (scope === 'risks' ? buildFocusSubgraph(graph, findings) : null), [graph, findings, scope]);
  const origin =
    blast?.targetKind === 'package' && blast.packageName
      ? `pkg:${blast.packageName}`
      : selectedPath
        ? `file:${selectedPath}`
        : '';
  const trace = useMemo(
    () => (scope === 'trace' && origin ? traceDependencies(graph, origin, direction, depth) : null),
    [scope, origin, graph, direction, depth],
  );
  const route = useMemo(() => (trace ? traceRoute(trace, destination, direction) : []), [trace, destination, direction]);
  const routeEdges = useMemo(() => new Set(route.map((edge) => edge.id)), [route]);
  const routeNodes = useMemo(() => new Set(route.flatMap((edge) => [edge.from, edge.to])), [route]);
  const cycleIndex = useMemo(
    () =>
      new Map<string, number>(
        graph.cycles.flatMap((group, index) => group.map((path) => [`file:${path}`, index] as const)),
      ),
    [graph.cycles],
  );
  const cycleBreaks = useMemo(
    () => (scope === 'cycles' && graph.cycles.length > 0 ? recommendCycleBreaks(graph) : []),
    [graph, scope],
  );
  const nodeById = useMemo(() => new Map(graph.nodes.map((node) => [node.id, node])), [graph.nodes]);
  const traceOptions = useMemo(
    () => [...(trace?.entries() ?? [])].sort(([a, x], [b, y]) => x.depth - y.depth || a.localeCompare(b)),
    [trace],
  );
  const hasOrigin = nodeById.has(origin);

  const visibleNodes = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase('zh-CN');
    const originNode = nodeById.get(origin);
    const candidates =
      focus && originNode && !focus.nodeIds.has(origin) ? [...focus.nodes, originNode] : focus?.nodes ?? graph.nodes;
    return candidates.filter((node) => {
      if (scope === 'trace') {
        return node.id === origin || (routeNodes.size ? routeNodes.has(node.id) : Boolean(trace?.has(node.id)));
      }
      if (!showPackages && node.kind !== 'file') return false;
      if (layerFilter !== 'all' && node.layer !== layerFilter) return false;
      if (scope === 'cycles' && !cycleIndex.has(node.id)) return false;
      return !needle || node.path.toLocaleLowerCase('zh-CN').includes(needle);
    });
  }, [focus, graph.nodes, showPackages, layerFilter, cycleIndex, scope, origin, trace, routeNodes, query, nodeById]);

  const visibleEdges = useMemo(() => {
    const ids = new Set(visibleNodes.map((node) => node.id));
    return graph.edges.filter((edge) => {
      if (!ids.has(edge.from) || !ids.has(edge.to)) return false;
      if (scope === 'cycles') return cycleIndex.get(edge.from) === cycleIndex.get(edge.to);
      if (scope === 'trace' && routeEdges.size) return routeEdges.has(edge.id);
      if (scope === 'trace' && depth === 'direct') {
        return direction === 'upstream' ? edge.to === origin : edge.from === origin;
      }
      return true;
    });
  }, [graph.edges, visibleNodes, scope, cycleIndex, routeEdges, depth, direction, origin]);

  const layout = useMemo(() => computeLayout(visibleNodes, size.width, size.height), [visibleNodes, size.width, size.height]);
  const tabStop = layout.byId.has(keyboardNode)
    ? keyboardNode
    : layout.byId.has(origin)
      ? origin
      : layout.nodes[0]?.node.id;

  useAutoCenter(origin, layout, size, setView);

  const layerCounts = useMemo(() => {
    const counts: Record<LayerId, number> = { ui: 0, logic: 0, data: 0, external: 0 };
    for (const node of visibleNodes) counts[node.layer] += 1;
    return counts;
  }, [visibleNodes]);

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

  const surgicalSet = useMemo(() => new Set((blast?.surgicalTargets ?? []).map((target) => target.path)), [blast]);
  const frozenSet = useMemo(() => new Set((blast?.frozenWhitelist ?? []).map((item) => item.path)), [blast]);

  const fitScale = Math.min(1, Math.max(0.02, (size.height - 52) / Math.max(1, layout.contentHeight)));
  const scale = view.zoom;
  const selectedNode = selectedPath
    ? graph.nodes.find((node) => node.kind === 'file' && node.path === selectedPath) ?? null
    : null;
  const loading = phase === 'ingesting' || phase === 'parsing';
  const percent = progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : null;

  const selectNode = useCallback(
    (node: ArchitectureNode) => {
      setDestination('');
      if (node.kind === 'file') focusNode(node.path);
      else focusPackage(node.path);
    },
    [focusNode, focusPackage],
  );

  const startTrace = useCallback(
    (node: ArchitectureNode) => {
      selectNode(node);
      setScope('trace');
    },
    [selectNode],
  );

  const exportBlueprint = useCallback(
    async (kind: 'svg' | 'png') => {
      try {
        const svg = renderBlueprintSvg({ label: source?.label ?? '未命名项目', graph });
        const name = `${safeFileName(source?.label ?? 'vibelens')}-blueprint`;
        if (kind === 'svg') downloadSvgFile(`${name}.svg`, svg);
        else await downloadPngFromSvg(`${name}@2x.png`, svg, 2);
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : '未知错误';
        useAppStore.setState({
          diagnostics: [...useAppStore.getState().diagnostics, `蓝图导出失败：${message}`],
        });
      }
    },
    [graph, source?.label],
  );

  const copyMermaid = useCallback(() => {
    const result = renderMermaidGraph(graph, findings);
    const trimmedHint = result.trimmed
      ? `；已裁剪，仅核心风险子图（${result.nodeCount}/${result.totalFileCount} 文件，非完整架构）`
      : '';
    void copyWithFeedback(
      result.code,
      `已复制 Mermaid 架构图（${result.nodeCount} 节点 / ${result.edgeCount} 条边）${trimmedHint}`,
    );
  }, [graph, findings]);

  const relatedFinding = useMemo(
    () =>
      findings.find((item) =>
        blast?.targetKind === 'package' ? item.scope.packageName === blast.packageName : item.file === selectedPath,
      ) ?? null,
    [findings, blast, selectedPath],
  );

  return (
    <>
      {graph.nodes.length > 0 && (
        <GraphToolbar
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          visibleNodeCount={visibleNodes.length}
          visibleEdgeCount={visibleEdges.length}
          cycleCount={graph.cycles.length}
          hiddenFocusFiles={focus?.hiddenFiles ?? 0}
          scope={scope}
          query={query}
          layerFilter={layerFilter}
          showPackages={showPackages}
          hasOrigin={hasOrigin}
          originNode={nodeById.get(origin)}
          direction={direction}
          depth={depth}
          destination={destination}
          traceHasDestination={Boolean(trace?.has(destination))}
          traceOptions={traceOptions}
          route={route}
          nodeById={nodeById}
          cycleBreaks={cycleBreaks}
          onScopeChange={(nextScope) => {
            setScope(nextScope);
            setQuery('');
            setLayerFilter('all');
            setDestination('');
            resetView();
          }}
          onQueryChange={setQuery}
          onLayerChange={setLayerFilter}
          onTogglePackages={() => setShowPackages((value) => !value)}
          onDirectionChange={(nextDirection) => {
            setDirection(nextDirection);
            setDestination('');
          }}
          onDepthChange={(nextDepth) => {
            setDepth(nextDepth);
            setDestination('');
          }}
          onDestinationChange={setDestination}
          onOpenSimulation={openSimulation}
          onOpenSource={openSource}
          onExportBlueprint={exportBlueprint}
          onCopyMermaid={copyMermaid}
        />
      )}

      {error && (
        <div className="banner error">
          <span className="stamp blocker">错误</span>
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
        </div>
        {phase === 'ready' && graph.nodes.length > 0 && (
          <div
            className="scan-sweep"
            key={`${source?.label ?? 'scan'}-${graph.nodes.length}-${graph.edges.length}`}
            aria-hidden="true"
          />
        )}
        {viewMode === 'matrix' && graph.nodes.length > 0 ? (
          <DependencyMatrixView
            graph={graph}
            findings={findings}
            selectedPath={selectedPath}
            onFocusFile={(path) => focusNode(path)}
            onOpenSource={openSource}
            onSimulateEdge={(cell) =>
              openSimulation({ path: cell.fromPath, mode: 'remove-edge', edgeId: cell.edgeId })
            }
            onOpenCapsule={(path) => {
              focusNode(path);
              setOverlay('capsule');
            }}
            onCopyMermaid={copyMermaid}
          />
        ) : (
          <>
            {graph.nodes.length > 0 && (
              <div className="canvas-zoom" role="group" aria-label="画布缩放">
                <button
                  className="tool-btn"
                  type="button"
                  aria-label="缩小"
                  disabled={view.zoom <= MIN_ZOOM}
                  onClick={() => setView((current) => ({ ...current, zoom: Math.max(MIN_ZOOM, current.zoom / 1.2) }))}
                >
                  −
                </button>
                <span className="zoom-readout">{Math.round(view.zoom * 100)}%</span>
                <button
                  className="tool-btn"
                  type="button"
                  aria-label="放大"
                  disabled={view.zoom >= MAX_ZOOM}
                  onClick={() => setView((current) => ({ ...current, zoom: Math.min(MAX_ZOOM, current.zoom * 1.2) }))}
                >
                  +
                </button>
                <button
                  className="tool-btn"
                  type="button"
                  title="适应画布，显示所有可见节点"
                  onClick={() => setView({ zoom: fitScale, x: 0, y: 0 })}
                >
                  全景
                </button>
              </div>
            )}

            <svg
              className={`graph-svg${blast ? ' focusing' : ''}`}
              width={size.width}
              height={size.height}
              role="group"
              aria-label="四层架构依赖图"
              onKeyDown={(event) => {
                if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
                const currentId = (event.target as SVGElement).closest('[data-graph-id]')?.getAttribute('data-graph-id') ?? '';
                const current = layout.byId.get(currentId);
                if (!current) return;
                event.preventDefault();
                const id = adjacentNode(layout.nodes, current, event.key as ArrowDirection);
                if (!id) return;
                const next = layout.byId.get(id);
                if (!next) return;
                const screenY = translateY + next.y * scale;
                const screenX = translateX + next.x * scale;
                if (
                  screenY < 0 ||
                  screenY + next.h * scale > size.height ||
                  screenX < 0 ||
                  screenX + next.w * scale > size.width
                ) {
                  centerOn(next);
                }
                event.currentTarget
                  .querySelector<SVGElement>(`[data-graph-id="${CSS.escape(id)}"]`)
                  ?.focus({ preventScroll: true });
              }}
            >
              <defs>
                <clipPath id="node-lettering">
                  <rect x="8" width={layout.nodeWidth - 15} height={NODE_HEIGHT} />
                </clipPath>
                <marker
                  id="arrow"
                  markerUnits="userSpaceOnUse"
                  viewBox="0 0 6 6"
                  refX="5.4"
                  refY="3"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M0,0 L6,3 L0,6 Z" fill="var(--line-strong)" />
                </marker>
                <marker
                  id="arrow-hot"
                  markerUnits="userSpaceOnUse"
                  viewBox="0 0 6 6"
                  refX="5.4"
                  refY="3"
                  markerWidth="7"
                  markerHeight="7"
                  orient="auto-start-reverse"
                >
                  <path d="M0,0 L6,3 L0,6 Z" fill="var(--seal-warn)" />
                </marker>
                <marker
                  id="arrow-trace"
                  markerUnits="userSpaceOnUse"
                  viewBox="0 0 6 6"
                  refX="5.4"
                  refY="3"
                  markerWidth="7"
                  markerHeight="7"
                  orient="auto"
                >
                  <path d="M0,0 L6,3 L0,6 Z" fill="var(--scope-accent)" />
                </marker>
              </defs>

              <rect className="graph-bg" width="100%" height="100%" fill="transparent" {...panHandlers} />

              <g transform={`translate(${translateX} ${translateY}) scale(${scale})`}>
                <GraphScene
                  layout={layout}
                  visibleEdges={visibleEdges}
                  layerCounts={layerCounts}
                  blast={blast}
                  surgicalSet={surgicalSet}
                  frozenSet={frozenSet}
                  involvedPaths={involvedPaths}
                  involvedIds={involvedIds}
                  routeEdges={routeEdges}
                  riskByFile={riskByFile}
                  evidenceByPackage={evidenceByPackage}
                  semanticRoles={semanticRoles}
                  tabStop={tabStop}
                  onKeyboardFocus={setKeyboardNode}
                  onSelectNode={selectNode}
                  onStartTrace={startTrace}
                />
              </g>
            </svg>

            {graph.nodes.length > 0 && visibleNodes.length === 0 && (
              <div className="graph-empty-filter">
                <strong>没有匹配的架构节点</strong>
                <span>清空搜索，或切回全部图层与完整依赖。</span>
                <button
                  className="btn"
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setLayerFilter('all');
                    setScope('all');
                    setShowPackages(true);
                  }}
                >
                  重置筛选
                </button>
              </div>
            )}
          </>
        )}
        {graph.nodes.length === 0 && !loading && <EmptyWorkspace />}

        {loading && (
          <div className="loading-overlay">
            <div className="loading-box">
              <div className="loading-title">
                <span>{progress?.label ?? '正在分析'}</span>
                <span>{progress && progress.total > 0 ? `${progress.done}/${progress.total}` : '—'}</span>
              </div>
              {percent !== null && (
                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${percent}%` }} />
                </div>
              )}
              <div className="loading-note">正在构建架构依赖图与规则检查结果</div>
            </div>
          </div>
        )}
      </div>

      {graph.nodes.length > 0 && viewMode === 'graph' && (
        <div className="canvas-foot explorer-foot">
          {hasOrigin ? (
            <>
              <span className="path" title={nodeById.get(origin)?.path}>
                {nodeById.get(origin)?.path}
              </span>
              {selectedNode && (
                <>
                  <button className="tool-btn" type="button" onClick={() => openSource(selectedNode.path)}>
                    查看源码
                  </button>
                  <button className="tool-btn" type="button" onClick={() => setOverlay('capsule')}>
                    TRAE 上下文包
                  </button>
                </>
              )}
              {scope !== 'trace' && (
                <button
                  className="tool-btn"
                  type="button"
                  onClick={() => {
                    setScope('trace');
                    setDestination('');
                    resetView();
                  }}
                >
                  追踪依赖
                </button>
              )}
              {relatedFinding && (
                <button
                  className="tool-btn"
                  type="button"
                  onClick={() => {
                    focusFinding(relatedFinding.id, { keepTab: true });
                    setWorkspaceView('risks');
                  }}
                >
                  关联风险
                </button>
              )}
            </>
          ) : (
            <span>选择节点以查看影响范围和引用路径</span>
          )}
          <span className="hint">拖动画布 · Ctrl / ⌘ + 滚轮缩放</span>
        </div>
      )}
    </>
  );
}
