import { useMemo } from 'react';
import type {
  ArchitectureEdge,
  ArchitectureNode,
  BlastRadius,
  LayerId,
  PackageEvidence,
  Severity,
} from '../../core/types';
import { LAYER_LABEL, LAYER_ORDER } from '../../core/types';
import { basename, truncateMiddle } from '../../core/utils/path';
import { copyWithFeedback } from '../../lib/clipboard';
import { useAppStore } from '../../state/store';
import { openContextMenu } from '../ContextMenu';
import type { ContextMenuItem } from '../ContextMenu';
import { edgePath, labelLimits, type Layout } from './layout';

export interface GraphSceneProps {
  layout: Layout;
  visibleEdges: ArchitectureEdge[];
  layerCounts: Record<LayerId, number>;
  blast: BlastRadius | null;
  surgicalSet: Set<string>;
  frozenSet: Set<string>;
  involvedPaths: Set<string>;
  involvedIds: Set<string>;
  routeEdges: Set<string>;
  riskByFile: Map<string, Record<Severity, number>>;
  evidenceByPackage: Map<string, PackageEvidence>;
  semanticRoles: Record<string, string>;
  tabStop: string | undefined;
  onKeyboardFocus: (nodeId: string) => void;
  onSelectNode: (node: ArchitectureNode) => void;
  onStartTrace: (node: ArchitectureNode) => void;
}

/** 架构画布的纯 SVG 场景：层头、分栏线、依赖边与节点卡片；平移缩放不触发此处重渲染。 */
export function GraphScene({
  layout,
  visibleEdges,
  layerCounts,
  blast,
  surgicalSet,
  frozenSet,
  involvedPaths,
  involvedIds,
  routeEdges,
  riskByFile,
  evidenceByPackage,
  semanticRoles,
  tabStop,
  onKeyboardFocus,
  onSelectNode,
  onStartTrace,
}: GraphSceneProps) {
  const openSource = useAppStore((state) => state.openSource);
  const focusFinding = useAppStore((state) => state.focusFinding);
  const setWorkspaceView = useAppStore((state) => state.setView);
  const openSimulation = useAppStore((state) => state.openSimulation);

  return useMemo(() => {
    const fileClass = (node: ArchitectureNode): string => {
      if (!blast) return 'node';
      if (node.path === blast.targetPath) return 'node target';
      if (surgicalSet.has(node.path)) return 'node surgical';
      if (frozenSet.has(node.path)) return 'node frozen';
      if (involvedPaths.has(node.path)) return 'node impacted';
      return 'node dim';
    };

    return (
      <>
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
          const limits = labelLimits(w);
          const label = truncateMiddle(isFile ? basename(node.path) : node.path, limits.name);
          const meta =
            w < 105
              ? `↑${node.fanIn} ↓${node.fanOut}`
              : !isFile
                ? `${node.packageInfo?.ecosystem ?? '包'} · ${node.fanIn} 处引用`
                : `被引 ${node.fanIn} · 依赖 ${node.fanOut}`;
          const metaLabel = truncateMiddle(meta, limits.meta);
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
              onFocus={() => onKeyboardFocus(node.id)}
              aria-label={
                isFile
                  ? `${node.path}，${LAYER_LABEL[node.layer]}${semanticRole ? `，${semanticRole}` : ''}`
                  : `${node.path} 外部包${packageEvidence ? `，${packageEvidence.reasons.join('；')}` : ''}`
              }
              onClick={() => onSelectNode(node)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  onSelectNode(node);
                }
              }}
              onContextMenu={(event) => {
                // 菜单项在右键那一刻按真实数据生成；运行时再读 store，不把 findings 加进渲染依赖。
                const nodeRisk = isFile ? riskByFile.get(node.path) : undefined;
                const riskCount = nodeRisk ? nodeRisk.blocker + nodeRisk.warning + nodeRisk.missing : 0;
                const items: ContextMenuItem[] = [
                  {
                    id: 'select',
                    label: blast ? '查看它的冲击波' : '选中并计算冲击波',
                    icon: 'zap',
                    run: () => onSelectNode(node),
                  },
                  {
                    id: 'trace',
                    label: '追踪依赖',
                    icon: 'layers',
                    run: () => onStartTrace(node),
                  },
                ];
                if (isFile) {
                  items.push({ id: 'source', label: '查看源码', icon: 'file', run: () => openSource(node.path) });
                  items.push({
                    id: 'simulate',
                    label: '推演变更影响',
                    icon: 'flask',
                    run: () => openSimulation({ path: node.path, mode: 'remove-node' }),
                  });
                  if (riskCount > 0) {
                    items.push({
                      id: 'risks',
                      label: `查看 ${riskCount} 条风险`,
                      icon: 'risks',
                      run: () => {
                        const first = useAppStore.getState().findings.find((item) => item.file === node.path);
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
                onSelectNode(node);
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
              {semanticRole && <line className="semantic-mark" x1="6" y1={h - 3} x2={w - 6} y2={h - 3} />}
            </g>
          );
        })}
      </>
    );
  }, [
    blast,
    evidenceByPackage,
    focusFinding,
    frozenSet,
    involvedIds,
    involvedPaths,
    layerCounts,
    layout,
    onKeyboardFocus,
    onSelectNode,
    onStartTrace,
    openSimulation,
    openSource,
    riskByFile,
    routeEdges,
    semanticRoles,
    setWorkspaceView,
    surgicalSet,
    tabStop,
    visibleEdges,
  ]);
}
