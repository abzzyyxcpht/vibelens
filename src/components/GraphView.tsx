import { useEffect, useMemo, useRef, useState } from 'react';
import { buildFocusSubgraph } from '../core/graph/subgraph';
import { renderBlueprintSvg } from '../core/health/blueprint';
import type { ArchitectureNode, LayerId, Severity } from '../core/types';
import { LAYER_LABEL, LAYER_ORDER } from '../core/types';
import { formatNumber } from '../core/utils/hash';
import { basename, truncateMiddle } from '../core/utils/path';
import { downloadPngFromSvg, downloadSvgFile, safeFileName } from '../lib/export';
import { copyWithFeedback } from '../lib/clipboard';
import { useAppStore } from '../state/store';
import { EmptyWorkspace } from './EmptyWorkspace';
import { Icon } from './icons';
import { openContextMenu } from './ContextMenu';
import type { ContextMenuItem } from './ContextMenu';
import { traceDependencies, traceRoute } from '../core/graph/trace';
import type { TraceDepth, TraceDirection } from '../core/graph/trace';
import { adjacentNode, type ArrowDirection } from './workspace/graphNavigation';
import '../styles/architecture-explorer.css';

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
  crossingRows: Map<string, number[]>;
}

const NODE_HEIGHT = 42;
const NODE_GAP = 17;
const START_Y = 42;

function computeLayout(nodes: ArchitectureNode[], width: number, height: number): Layout {
  const colWidth = width / 4;
  // 窄屏下允许节点压缩到 64px，避免四列节点互相覆盖并被画布裁切。
  const gutter = width < 560 ? 18 : Math.min(68, colWidth * 0.21);
  const nodeWidth = colWidth - gutter;
  const byLayer: Record<LayerId, ArchitectureNode[]> = { ui: [], logic: [], data: [], external: [] };
  for (const node of nodes) byLayer[node.layer].push(node);

  const maxCount = Math.max(1, ...LAYER_ORDER.map((layer) => byLayer[layer].length));
  const contentHeight = Math.max(height - 62, START_Y + maxCount * (NODE_HEIGHT + NODE_GAP));
  const laidOut: LayoutNode[] = [];
  LAYER_ORDER.forEach((layer, column) => {
    const list = byLayer[layer];
    const stackHeight = list.length * (NODE_HEIGHT + NODE_GAP) - NODE_GAP;
    const startY = START_Y + Math.max(0, (Math.min(height - 62, contentHeight) - START_Y - stackHeight) / 2);
    list.forEach((node, index) => {
      laidOut.push({
        node,
        x: column * colWidth + gutter / 2,
        y: startY + index * (NODE_HEIGHT + NODE_GAP),
        w: nodeWidth,
        h: NODE_HEIGHT,
      });
    });
  });

  // Long edges cross intermediate layers only in gaps between nodes.
  const crossingRows = new Map<string, number[]>();
  for (let left = 0; left < LAYER_ORDER.length - 2; left += 1) {
    for (let right = left + 2; right < LAYER_ORDER.length; right += 1) {
      const between = laidOut.filter((item) => item.x > (left + 1) * colWidth && item.x < right * colWidth).sort((a, b) => a.y - b.y);
      let end = 25;
      const rows: number[] = [];
      for (const item of between) {
        if (item.y - end > 8) rows.push((end + item.y) / 2);
        end = Math.max(end, item.y + item.h);
      }
      if (between.length) {
        rows.push(end + NODE_GAP / 2);
        crossingRows.set(`${left}-${right}`, rows);
      }
    }
  }
  return {
    nodes: laidOut,
    byId: new Map(laidOut.map((item) => [item.node.id, item])),
    contentHeight,
    colWidth,
    nodeWidth,
    crossingRows,
  };
}

function edgePath(from: LayoutNode, to: LayoutNode, layout: Layout): string {
  const a = LAYER_ORDER.indexOf(from.node.layer);
  const b = LAYER_ORDER.indexOf(to.node.layer);
  const lanes = layout.crossingRows.get(`${Math.min(a, b)}-${Math.max(a, b)}`);
  if (lanes?.length) {
    const sign = a < b ? 1 : -1;
    const start = from.x + (sign > 0 ? from.w : 0);
    const end = to.x + (sign > 0 ? 0 : to.w);
    const shoulder = sign * (layout.colWidth - layout.nodeWidth) / 2;
    const y1 = from.y + from.h / 2;
    const y2 = to.y + to.h / 2;
    const midpoint = (y1 + y2) / 2;
    const lane = lanes.reduce((best, y) => Math.abs(y - midpoint) < Math.abs(best - midpoint) ? y : best);
    return `M ${start} ${y1} H ${start + shoulder} V ${lane} H ${end - shoulder} V ${y2} H ${end}`;
  }
  if (from.x === to.x) {
    const side = from.x + from.w;
    const outer = side + 12;
    const start = from.y + from.h * 0.65;
    const end = to.y + to.h * 0.35;
    return `M ${side} ${start} C ${outer} ${start}, ${outer} ${end}, ${side} ${end}`;
  }
  if (from.x > to.x) {
    const start = from.x;
    const end = to.x + to.w;
    const bend = Math.max(18, (start - end) * 0.3);
    const y1 = from.y + from.h / 2;
    const y2 = to.y + to.h / 2;
    return `M ${start} ${y1} C ${start - bend} ${y1}, ${end + bend} ${y2}, ${end} ${y2}`;
  }
  const x1 = from.x + from.w;
  const y1 = from.y + from.h / 2;
  const x2 = to.x;
  const y2 = to.y + to.h / 2;
  const offset = Math.max(26, Math.abs(x2 - x1) * 0.3);
  return `M ${x1} ${y1} C ${x1 + offset} ${y1}, ${x2 - offset} ${y2}, ${x2} ${y2}`;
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
  const openSource = useAppStore((state) => state.openSource);
  const setWorkspaceView = useAppStore((state) => state.setView);
  const focusFinding = useAppStore((state) => state.focusFinding);
  const dismissError = useAppStore((state) => state.dismissError);
  const dismissDiagnostics = useAppStore((state) => state.dismissDiagnostics);
  const source = useAppStore((state) => state.source);

  const stageRef = useRef<HTMLDivElement>(null);
  const panRef = useRef<{ startX: number; startY: number; baseX: number; baseY: number } | null>(null);
  const [size, setSize] = useState({ width: 900, height: 520 });
  const [showPackages, setShowPackages] = useState(true);
  const [exportOpen, setExportOpen] = useState(false);
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 });
  const [scope, setScope] = useState<'all' | 'risks' | 'cycles' | 'trace'>('all');
  const [query, setQuery] = useState('');
  const [layerFilter, setLayerFilter] = useState<LayerId | 'all'>('all');
  const [direction, setDirection] = useState<TraceDirection>('upstream');
  const [depth, setDepth] = useState<TraceDepth>('all');
  const [destination, setDestination] = useState('');
  const [keyboardNode, setKeyboardNode] = useState('');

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
    setScope(fileNodeCount > 35 ? 'risks' : 'all');
    setQuery('');
    setLayerFilter('all');
    setDestination('');
  }, [graph, fileNodeCount]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'r' && event.key !== 'R') return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (useAppStore.getState().overlay !== 'none') return;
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
      // 画布没有节点时没有任何可缩放的内容，滚轮必须原样放行。
      if (graph.nodes.length === 0 || (!event.ctrlKey && !event.metaKey)) return;
      const next = Math.min(2.5, Math.max(0.16, view.zoom * (event.deltaY < 0 ? 1.12 : 0.89)));
      // 已到缩放边界时不再拦截，否则滚轮会「卡死」在这里。
      if (next === view.zoom) return;
      event.preventDefault();
      setView((current) => ({ ...current, zoom: next }));
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, [graph.nodes.length, view.zoom]);

  const focus = useMemo(() => scope === 'risks' ? buildFocusSubgraph(graph, findings) : null, [graph, findings, scope]);
  const origin = blast?.targetKind === 'package' && blast.packageName ? `pkg:${blast.packageName}` : selectedPath ? `file:${selectedPath}` : '';
  const trace = useMemo(() => scope === 'trace' && origin ? traceDependencies(graph, origin, direction, depth) : null, [scope, origin, graph, direction, depth]);
  const route = useMemo(() => trace ? traceRoute(trace, destination, direction) : [], [trace, destination, direction]);
  const routeEdges = useMemo(() => new Set(route.map((e) => e.id)), [route]);
  const routeNodes = useMemo(() => new Set(route.flatMap((e) => [e.from, e.to])), [route]);
  const cycleIndex = useMemo(() => new Map<string, number>(graph.cycles.flatMap((group, index) => group.map((path) => [`file:${path}`, index] as const))), [graph.cycles]);
  const nodeById = useMemo(() => new Map(graph.nodes.map((node) => [node.id, node])), [graph.nodes]);
  const traceOptions = useMemo(() => [...(trace?.entries() ?? [])].sort(([a, x], [b, y]) => x.depth - y.depth || a.localeCompare(b)), [trace]);
  const hasOrigin = nodeById.has(origin);
  const focusMode = scope === 'risks';

  const visibleNodes = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase('zh-CN');
    const candidates = focus && origin && !focus.nodeIds.has(origin) && nodeById.has(origin)
      ? [...focus.nodes, nodeById.get(origin)!] : focus?.nodes ?? graph.nodes;
    return candidates.filter((node) => {
      if (scope === 'trace') return node.id === origin || (routeNodes.size ? routeNodes.has(node.id) : trace?.has(node.id));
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
      if (scope === 'trace' && depth === 'direct') return direction === 'upstream' ? edge.to === origin : edge.from === origin;
      return true;
    });
  }, [graph.edges, visibleNodes, scope, cycleIndex, routeEdges, depth, direction, origin]);
  const filteredNodes = visibleNodes;
  const layout = useMemo(() => computeLayout(filteredNodes, size.width, size.height), [filteredNodes, size.width, size.height]);
  const tabStop = layout.byId.has(keyboardNode) ? keyboardNode : layout.byId.has(origin) ? origin : layout.nodes[0]?.node.id;

  const layerCounts = useMemo(() => {
    const counts: Record<LayerId, number> = { ui: 0, logic: 0, data: 0, external: 0 };
    for (const node of filteredNodes) {
      counts[node.layer] += 1;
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

  const fitScale = Math.min(1, Math.max(0.02, (size.height - 52) / Math.max(1, layout.contentHeight)));
  const scale = view.zoom;
  const translateX = (size.width - size.width * scale) / 2 + view.x;
  const translateY = 10 + view.y;

  useEffect(() => {
    if (!origin) return;
    const item = layout.byId.get(origin);
    if (!item) return;
    // 窄屏（手机）保持四层全图可见：自动居中会把另外三层推出视口。
    if (size.width < 560) return;
    setView((current) => {
      const nextScale = current.zoom;
      const top = 10 + item.y * nextScale + current.y;
      const left = (size.width - size.width * nextScale) / 2 + item.x * nextScale + current.x;
      if (top >= 0 && top + item.h * nextScale <= size.height - 35 && left >= 0 && left + item.w * nextScale <= size.width) return current;
      return {
        ...current,
        x: nextScale * (size.width / 2 - item.x - item.w / 2),
        y: size.height / 2 - 10 - nextScale * (item.y + item.h / 2),
      };
    });
  }, [origin, layout, size.width, size.height]);

  const selectedNode = selectedPath
    ? graph.nodes.find((node) => node.kind === 'file' && node.path === selectedPath) ?? null
    : null;

  const loading = phase === 'ingesting' || phase === 'parsing';
  const percent = progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : null;

  // Panning and wheel zoom only update the outer SVG transform, not each node and edge.
  const scene = useMemo(() => {
    const fileClass = (node: ArchitectureNode): string => {
      if (!blast) return 'node';
      if (node.path === blast.targetPath) return 'node target';
      if (surgicalSet.has(node.path)) return 'node surgical';
      if (frozenSet.has(node.path)) return 'node frozen';
      if (involvedPaths.has(node.path)) return 'node impacted';
      return 'node dim';
    };

    return <>
      {LAYER_ORDER.map((layer, column) => {
        const headerX = column * layout.colWidth + (layout.colWidth - layout.nodeWidth) / 2;
        return (
          <g key={layer} transform={`translate(${headerX} 0)`}>
            <text className="layer-head-name" y="14">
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
          if (routeEdges.has(edge.id)) className += ' trace-edge';
          else if (hot) className += ' hot';
          else if (involvedIds.has(edge.from) || involvedIds.has(edge.to)) className += ' related';
          else className += ' dim';
        }
        return (
          <path
            key={edge.id}
            className={className}
            d={edgePath(from, to, layout)}
            markerEnd={routeEdges.has(edge.id) ? 'url(#arrow-trace)' : hot ? 'url(#arrow-hot)' : 'url(#arrow)'}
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
        // 文字可用宽度 = 节点宽 − 两侧各 9px；Geist 600 在 11px 下文件名最宽约 5.9px/字符，
        // 等宽元信息固定 6px/字符。窄屏节点只有 64px，下限必须跟着放宽，否则文字会冲出节点框。
        const nameLimit = Math.max(6, Math.min(34, Math.floor((w - 18) / 5.9)));
        const metaLimit = Math.max(6, Math.floor((w - 18) / 6));
        const label = truncateMiddle(
          node.kind === 'package' ? node.path : basename(node.path),
          nameLimit,
        );
        const meta = w < 105
          ? `↑${node.fanIn} ↓${node.fanOut}`
          : node.kind === 'package'
            ? `${node.packageInfo?.ecosystem ?? '包'} · ${node.fanIn} 处引用`
            : `被引 ${node.fanIn} · 依赖 ${node.fanOut}`;
        const metaLabel = truncateMiddle(meta, metaLimit);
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
            data-graph-id={node.id}
            tabIndex={node.id === tabStop ? 0 : -1}
            onFocus={() => setKeyboardNode(node.id)}
            aria-label={
              isFile
                ? `${node.path}，${LAYER_LABEL[node.layer]}${semanticRole ? `，${semanticRole}` : ''}`
                : `${node.path} 外部包${packageEvidence ? `，${packageEvidence.reasons.join('；')}` : ''}`
            }
            onClick={() => {
              setDestination('');
              if (isFile) focusNode(node.path);
              else focusPackage(node.path);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                setDestination('');
                if (isFile) focusNode(node.path);
                else focusPackage(node.path);
              }
            }}
            onContextMenu={(event) => {
              // 菜单项在右键那一刻按真实数据生成；运行时再读 store，不把 findings 加进渲染依赖。
              const risk = isFile ? riskByFile.get(node.path) : undefined;
              const riskCount = risk ? risk.blocker + risk.warning + risk.missing : 0;
              const select = () => {
                setDestination('');
                if (isFile) focusNode(node.path);
                else focusPackage(node.path);
              };
              const items: ContextMenuItem[] = [
                {
                  id: 'select',
                  label: blast ? '查看它的冲击波' : '选中并计算冲击波',
                  icon: 'zap',
                  run: select,
                },
                {
                  id: 'trace',
                  label: '追踪依赖',
                  icon: 'layers',
                  run: () => {
                    select();
                    setScope('trace');
                  },
                },
              ];
              if (isFile) {
                items.push({ id: 'source', label: '查看源码', icon: 'file', run: () => openSource(node.path) });
                if (riskCount > 0) {
                  items.push({
                    id: 'risks',
                    label: `查看 ${riskCount} 条风险`,
                    icon: 'risks',
                    run: () => {
                      const first = useAppStore
                        .getState()
                        .findings.find((item) => item.file === node.path);
                      if (!first) return;
                      focusFinding(first.id, { keepTab: true });
                      setWorkspaceView('risks');
                    },
                  });
                }
              }
              items.push({
                id: 'copy',
                label: '复制路径',
                icon: 'link',
                run: () => void copyWithFeedback(node.path, `已复制 ${node.path}`),
              });
              // 右键先选中节点，菜单里的「追踪依赖」等动作都基于它。
              select();
              openContextMenu(event, items, node.path);
            }}
          >
            <title>{title}</title>
            <rect className="node-box" width={w} height={h} rx="5" />
            <rect className={`node-layer layer-${node.layer}`} x="1" y="7" rx="1.5" width="3" height={h - 14} />
            <text className="node-name" clipPath="url(#node-lettering)" x="9" y="17">
              {label}
            </text>
            <text className="node-meta" clipPath="url(#node-lettering)" x="9" y="33">
              {metaLabel}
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
    </>;
  }, [blast, evidenceByPackage, focusNode, focusPackage, frozenSet, involvedIds, involvedPaths,
    layerCounts, layout, riskByFile, routeEdges, semanticRoles, surgicalSet, visibleEdges, tabStop]);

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
      <>
        <header className="explorer-head">
          <div><Icon name="architecture" size={23} /><h1>架构探索</h1></div>
          <span>{formatNumber(visibleNodes.length)} 个节点 · {formatNumber(visibleEdges.length)} 条依赖</span>
        </header>
        <div className="canvas-toolbar explorer-tools">
          <select className="category-select" aria-label="架构观察范围" value={scope} onChange={(e) => {
            setScope(e.target.value as typeof scope);
            setQuery('');
            setLayerFilter('all');
            setDestination('');
            setView({ zoom: 1, x: 0, y: 0 });
          }}>
            <option value="all">完整架构</option>
            <option value="risks">风险与核心模块</option>
            <option value="cycles" disabled={!graph.cycles.length}>循环依赖（{graph.cycles.length}）</option>
            <option value="trace" disabled={!hasOrigin}>追踪选中节点</option>
          </select>
          {scope !== 'trace' && <>
            <label className="explorer-search"><Icon name="search" /><input id="graph-search" type="search" value={query}
              onChange={(e) => setQuery(e.target.value)} placeholder="搜索节点" aria-label="搜索架构文件或外部模块" autoComplete="off" /></label>
            <select className="category-select" value={layerFilter} aria-label="按架构层筛选" onChange={(e) => setLayerFilter(e.target.value as LayerId | 'all')}>
              <option value="all">全部层</option>
              {LAYER_ORDER.map((layer) => <option key={layer} value={layer}>{LAYER_LABEL[layer]}</option>)}
            </select>
            <button className={`tool-btn ${showPackages ? 'on' : ''}`} type="button" aria-pressed={showPackages}
              onClick={() => setShowPackages((v) => !v)}>外部包</button>
          </>}
          <div className="explorer-export">
            <button className="tool-btn" type="button" onClick={() => setOverlay('simulate')}><Icon name="flask" />推演</button>
            <div className="blueprint-export" onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) setExportOpen(false);
            }} onKeyDown={(e) => {
              if (e.key === 'Escape') { setExportOpen(false); e.currentTarget.querySelector('button')?.focus(); }
            }}>
              <button className="tool-btn" type="button" aria-expanded={exportOpen}
                onClick={() => setExportOpen((v) => !v)}><Icon name="download" />蓝图</button>
              {exportOpen && <div className="blueprint-menu">
                <button type="button" onClick={() => void exportBlueprint('svg')}>下载 SVG</button>
                <button type="button" onClick={() => void exportBlueprint('png')}>下载 PNG 2x</button>
              </div>}
            </div>
          </div>
        </div>
        {focusMode && !!focus?.hiddenFiles && <p className="trace-note">已收起 {focus.hiddenFiles} 个文件。切回完整架构可查看。</p>}
        {scope === 'cycles' && <p className="trace-note">仅显示同一强连通分量内的依赖。每个环内节点都可以沿依赖返回自身。</p>}
        {scope === 'trace' && hasOrigin && <div className="trace-controls">
          <div className="trace-toolbar">
            <strong title={nodeById.get(origin)?.path}>{basename(nodeById.get(origin)!.path)}</strong>
            <select aria-label="追踪方向" className="category-select" value={direction} onChange={(e) => {setDirection(e.target.value as TraceDirection); setDestination('');}}>
              <option value="upstream">谁引用它</option><option value="downstream">它依赖谁</option>
            </select>
            <select aria-label="追踪深度" className="category-select" value={depth} onChange={(e) => {setDepth(e.target.value as TraceDepth); setDestination('');}}>
              <option value="all">含间接关系</option><option value="direct">仅直接关系</option>
            </select>
            <select aria-label="查看依赖路径" className="category-select trace-destination" value={trace?.has(destination) ? destination : ''} onChange={(e) => setDestination(e.target.value)}>
              <option value="">全部关联节点（{traceOptions.length}）</option>
              {traceOptions.map(([id, entry]) => <option key={id} value={id}>{entry.depth} 跳 · {nodeById.get(id)?.path ?? id}</option>)}
            </select>
          </div>
          {route.length ? <ol className="trace-route" aria-label="依赖路径，按导入顺序">
            {route.map((edge, index) => <li key={edge.id}>
              <button type="button" title={`${nodeById.get(edge.from)?.path} 第 ${edge.line} 行`} onClick={() => openSource(nodeById.get(edge.from)!.path, edge.line)}>
                {basename(nodeById.get(edge.from)!.path)}:{edge.line}
              </button><span aria-hidden="true">→</span>
              {index === route.length - 1 && <b title={nodeById.get(edge.to)?.path}>{basename(nodeById.get(edge.to)!.path)}</b>}
            </li>)}
          </ol> : !traceOptions.length && <p>扫描图中没有这个方向的依赖记录。</p>}
        </div>}
      </>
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
        {graph.nodes.length > 0 && (
          <div className="canvas-zoom" role="group" aria-label="画布缩放">
            <button
              className="tool-btn"
              type="button"
              aria-label="缩小"
              disabled={view.zoom <= 0.16}
              onClick={() => setView((current) => ({ ...current, zoom: Math.max(0.16, current.zoom / 1.2) }))}
            >−</button>
            <span className="zoom-readout">{Math.round(view.zoom * 100)}%</span>
            <button className="tool-btn" type="button" aria-label="放大" disabled={view.zoom >= 2.5}
              onClick={() => setView((current) => ({ ...current, zoom: Math.min(2.5, current.zoom * 1.2) }))}>+</button>
            <button className="tool-btn" type="button" title="适应画布，显示所有可见节点"
              onClick={() => setView({ zoom: fitScale, x: 0, y: 0 })}>全景</button>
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
            const current = layout.byId.get((event.target as SVGElement).closest('[data-graph-id]')?.getAttribute('data-graph-id') ?? '');
            if (!current) return;
            event.preventDefault();
            const id = adjacentNode(layout.nodes, current, event.key as ArrowDirection);
            if (!id) return;
            const next = layout.byId.get(id)!;
            const screenY = translateY + next.y * scale;
            const screenX = translateX + next.x * scale;
            if (screenY < 0 || screenY + next.h * scale > size.height || screenX < 0 || screenX + next.w * scale > size.width) {
              setView((v) => ({ ...v, x: scale * (size.width / 2 - next.x - next.w / 2),
                y: size.height / 2 - 10 - scale * (next.y + next.h / 2) }));
            }
            event.currentTarget.querySelector<SVGElement>(`[data-graph-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
          }}
        >
          <defs>
            <clipPath id="node-lettering"><rect x="8" width={layout.nodeWidth - 15} height={NODE_HEIGHT} /></clipPath>
            <marker id="arrow" markerUnits="userSpaceOnUse" viewBox="0 0 6 6" refX="5.4" refY="3" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M0,0 L6,3 L0,6 Z" fill="var(--line-strong)" />
            </marker>
            <marker id="arrow-hot" markerUnits="userSpaceOnUse" viewBox="0 0 6 6" refX="5.4" refY="3" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0,0 L6,3 L0,6 Z" fill="var(--seal-warn)" />
            </marker>
            <marker id="arrow-trace" markerUnits="userSpaceOnUse" viewBox="0 0 6 6" refX="5.4" refY="3" markerWidth="7" markerHeight="7" orient="auto">
              <path d="M0,0 L6,3 L0,6 Z" fill="var(--scope-accent)" />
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
            {scene}
          </g>
        </svg>

        {graph.nodes.length > 0 && filteredNodes.length === 0 && (
          <div className="graph-empty-filter">
            <strong>没有匹配的架构节点</strong>
            <span>清空搜索，或切回全部图层与完整依赖。</span>
            <button className="btn" type="button" onClick={() => {
              setQuery('');
              setLayerFilter('all');
              setScope('all');
              setShowPackages(true);
            }}>重置筛选</button>
          </div>
        )}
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
              {percent !== null && <div className="progress-track">
                <div className="progress-fill" style={{ width: `${percent}%` }} />
              </div>}
              <div className="loading-note">AST 解析在 Web Worker 内执行，源码不离开本机</div>
            </div>
          </div>
        )}
      </div>

      {graph.nodes.length > 0 && <div className="canvas-foot explorer-foot">
        {hasOrigin ? <>
          <span className="path" title={nodeById.get(origin)?.path}>{nodeById.get(origin)?.path}</span>
          {selectedNode && <button className="tool-btn" type="button" onClick={() => openSource(selectedNode.path)}>查看源码</button>}
          {scope !== 'trace' && <button className="tool-btn" type="button" onClick={() => {
            setScope('trace'); setDestination(''); setView({ zoom: 1, x: 0, y: 0 });
          }}>追踪依赖</button>}
          {findings.some((item) => blast?.targetKind === 'package' ? item.scope.packageName === blast.packageName : item.file === selectedPath) &&
            <button className="tool-btn" type="button" onClick={() => {
              const first = findings.find((item) => blast?.targetKind === 'package' ? item.scope.packageName === blast.packageName : item.file === selectedPath);
              if (first) { focusFinding(first.id, { keepTab: true }); setWorkspaceView('risks'); }
            }}>关联风险</button>}
        </> : <span>选择节点以查看影响范围和引用路径</span>}
        <span className="hint">拖动画布 · Ctrl / ⌘ + 滚轮缩放</span>
      </div>}
    </>
  );
}
