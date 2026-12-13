import { useState } from 'react';
import type { CycleBreakRecommendation } from '../../core/graph/cycleBreak';
import type { TraceDepth, TraceDirection, TraceLink } from '../../core/graph/trace';
import type { ArchitectureEdge, ArchitectureNode, LayerId } from '../../core/types';
import { LAYER_LABEL, LAYER_ORDER } from '../../core/types';
import { formatNumber } from '../../core/utils/hash';
import { basename } from '../../core/utils/path';
import { Icon } from '../icons';

export type GraphScope = 'all' | 'risks' | 'cycles' | 'trace';
export type ArchitectureMode = 'graph' | 'matrix';

export interface GraphToolbarProps {
  viewMode: ArchitectureMode;
  onViewModeChange: (mode: ArchitectureMode) => void;
  visibleNodeCount: number;
  visibleEdgeCount: number;
  cycleCount: number;
  hiddenFocusFiles: number;
  scope: GraphScope;
  query: string;
  layerFilter: LayerId | 'all';
  showPackages: boolean;
  hasOrigin: boolean;
  originNode: ArchitectureNode | undefined;
  direction: TraceDirection;
  depth: TraceDepth;
  destination: string;
  traceHasDestination: boolean;
  traceOptions: [string, TraceLink][];
  route: ArchitectureEdge[];
  nodeById: Map<string, ArchitectureNode>;
  cycleBreaks: CycleBreakRecommendation[];
  onScopeChange: (scope: GraphScope) => void;
  onQueryChange: (query: string) => void;
  onLayerChange: (layer: LayerId | 'all') => void;
  onTogglePackages: () => void;
  onDirectionChange: (direction: TraceDirection) => void;
  onDepthChange: (depth: TraceDepth) => void;
  onDestinationChange: (destination: string) => void;
  onOpenSimulation: (seed?: { path: string; mode: 'remove-edge'; edgeId: string }) => void;
  onOpenSource: (path: string, line?: number) => void;
  onExportBlueprint: (kind: 'svg' | 'png') => Promise<void>;
  onCopyMermaid?: () => void;
}

/** 架构探索页顶栏、筛选工具条、依赖追踪栏与最小影响拆环建议条。 */
export function GraphToolbar({
  viewMode,
  onViewModeChange,
  visibleNodeCount,
  visibleEdgeCount,
  cycleCount,
  hiddenFocusFiles,
  scope,
  query,
  layerFilter,
  showPackages,
  hasOrigin,
  originNode,
  direction,
  depth,
  destination,
  traceHasDestination,
  traceOptions,
  route,
  nodeById,
  cycleBreaks,
  onScopeChange,
  onQueryChange,
  onLayerChange,
  onTogglePackages,
  onDirectionChange,
  onDepthChange,
  onDestinationChange,
  onOpenSimulation,
  onOpenSource,
  onExportBlueprint,
  onCopyMermaid,
}: GraphToolbarProps) {
  const [exportOpen, setExportOpen] = useState(false);

  const runExport = async (kind: 'svg' | 'png') => {
    setExportOpen(false);
    await onExportBlueprint(kind);
  };

  return (
    <>
      <header className="explorer-head">
        <div>
          <Icon name="architecture" size={23} />
          <h1>架构探索</h1>
        </div>
        <div className="explorer-head-right">
          <div className="mode-switch" role="group" aria-label="架构展示视图">
            <button
              type="button"
              className={viewMode === 'graph' ? 'on' : ''}
              aria-pressed={viewMode === 'graph'}
              onClick={() => onViewModeChange('graph')}
            >
              拓扑图谱
            </button>
            <button
              type="button"
              className={viewMode === 'matrix' ? 'on' : ''}
              aria-pressed={viewMode === 'matrix'}
              onClick={() => onViewModeChange('matrix')}
            >
              依赖矩阵
            </button>
          </div>
          <span>
            {formatNumber(visibleNodeCount)} 个节点 · {formatNumber(visibleEdgeCount)} 条依赖
          </span>
        </div>
      </header>

      {viewMode === 'graph' && (
      <div className="canvas-toolbar explorer-tools">
        <select
          className="category-select"
          aria-label="架构观察范围"
          value={scope}
          onChange={(event) => onScopeChange(event.target.value as GraphScope)}
        >
          <option value="all">完整架构</option>
          <option value="risks">风险与核心模块</option>
          <option value="cycles" disabled={cycleCount === 0}>
            循环依赖（{cycleCount}）
          </option>
          <option value="trace" disabled={!hasOrigin}>
            追踪选中节点
          </option>
        </select>

        {scope !== 'trace' && (
          <>
            <label className="explorer-search">
              <Icon name="search" />
              <input
                id="graph-search"
                type="search"
                value={query}
                onChange={(event) => onQueryChange(event.target.value)}
                placeholder="搜索节点"
                aria-label="搜索架构文件或外部模块"
                autoComplete="off"
              />
            </label>
            <select
              className="category-select"
              value={layerFilter}
              aria-label="按架构层筛选"
              onChange={(event) => onLayerChange(event.target.value as LayerId | 'all')}
            >
              <option value="all">全部层</option>
              {LAYER_ORDER.map((layer) => (
                <option key={layer} value={layer}>
                  {LAYER_LABEL[layer]}
                </option>
              ))}
            </select>
            <button
              className={`tool-btn ${showPackages ? 'on' : ''}`}
              type="button"
              aria-pressed={showPackages}
              onClick={onTogglePackages}
            >
              外部包
            </button>
          </>
        )}

        <div className="explorer-export">
          <button className="tool-btn" type="button" onClick={() => onOpenSimulation()}>
            <Icon name="flask" />
            推演
          </button>
          {onCopyMermaid && (
            <button
              className="tool-btn"
              type="button"
              title="复制确定性 Mermaid 架构流程图代码"
              onClick={onCopyMermaid}
            >
              <Icon name="architecture" />
              Mermaid
            </button>
          )}
          <div
            className="blueprint-export"
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setExportOpen(false);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                setExportOpen(false);
                event.currentTarget.querySelector('button')?.focus();
              }
            }}
          >
            <button
              className="tool-btn"
              type="button"
              aria-expanded={exportOpen}
              onClick={() => setExportOpen((value) => !value)}
            >
              <Icon name="download" />
              蓝图
            </button>
            {exportOpen && (
              <div className="blueprint-menu">
                <button type="button" onClick={() => void runExport('svg')}>
                  下载 SVG
                </button>
                <button type="button" onClick={() => void runExport('png')}>
                  下载 PNG 2x
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
      )}

      {viewMode === 'graph' && scope === 'risks' && hiddenFocusFiles > 0 && (
        <p className="trace-note">已收起 {hiddenFocusFiles} 个文件。切回完整架构可查看。</p>
      )}

      {viewMode === 'graph' && scope === 'cycles' && (
        <div className="cycle-break-bar" role="region" aria-label="拆环建议">
          <p className="cycle-break-caption">
            仅显示同一强连通分量内的依赖。以下为按最小波及面与逆向分层计算的优先拆环边：
          </p>
          {cycleBreaks.length > 0 && (
            <ul className="cycle-break-list">
              {cycleBreaks.slice(0, 3).map((rec) => (
                <li key={rec.edgeId}>
                  <span className="cycle-break-edge mono">
                    {basename(rec.fromPath)}:{rec.line} → {basename(rec.toPath)}
                  </span>
                  <span className="cycle-break-reason">{rec.reason}</span>
                  <div className="cycle-break-actions">
                    <button
                      className="tool-btn"
                      type="button"
                      onClick={() => onOpenSource(rec.fromPath, rec.line)}
                    >
                      查看导入行
                    </button>
                    <button
                      className="tool-btn"
                      type="button"
                      onClick={() =>
                        onOpenSimulation({ path: rec.fromPath, mode: 'remove-edge', edgeId: rec.edgeId })
                      }
                    >
                      推演拆环
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {viewMode === 'graph' && scope === 'trace' && hasOrigin && originNode && (
        <div className="trace-controls">
          <div className="trace-toolbar">
            <strong title={originNode.path}>{basename(originNode.path)}</strong>
            <select
              aria-label="追踪方向"
              className="category-select"
              value={direction}
              onChange={(event) => onDirectionChange(event.target.value as TraceDirection)}
            >
              <option value="upstream">谁引用它</option>
              <option value="downstream">它依赖谁</option>
            </select>
            <select
              aria-label="追踪深度"
              className="category-select"
              value={depth}
              onChange={(event) => onDepthChange(event.target.value as TraceDepth)}
            >
              <option value="all">含间接关系</option>
              <option value="direct">仅直接关系</option>
            </select>
            <select
              aria-label="查看依赖路径"
              className="category-select trace-destination"
              value={traceHasDestination ? destination : ''}
              onChange={(event) => onDestinationChange(event.target.value)}
            >
              <option value="">全部关联节点（{traceOptions.length}）</option>
              {traceOptions.map(([id, entry]) => (
                <option key={id} value={id}>
                  {entry.depth} 跳 · {nodeById.get(id)?.path ?? id}
                </option>
              ))}
            </select>
          </div>
          {route.length > 0 ? (
            <ol className="trace-route" aria-label="依赖路径，按导入顺序">
              {route.map((edge, index) => {
                const fromPath = nodeById.get(edge.from)?.path ?? edge.from;
                const toPath = nodeById.get(edge.to)?.path ?? edge.to;
                return (
                  <li key={edge.id}>
                    <button
                      type="button"
                      title={`${fromPath} 第 ${edge.line} 行`}
                      onClick={() => onOpenSource(fromPath, edge.line)}
                    >
                      {basename(fromPath)}:{edge.line}
                    </button>
                    <span aria-hidden="true">→</span>
                    {index === route.length - 1 && <b title={toPath}>{basename(toPath)}</b>}
                  </li>
                );
              })}
            </ol>
          ) : (
            !traceOptions.length && <p>扫描图中没有这个方向的依赖记录。</p>
          )}
        </div>
      )}
    </>
  );
}
