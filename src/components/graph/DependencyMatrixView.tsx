import { useMemo, useState } from 'react';
import { buildDependencyMatrix, type MatrixCell, type MatrixRelation } from '../../core/graph/matrix';
import { LAYER_LABEL, type ArchitectureGraph, type Finding } from '../../core/types';
import { basename } from '../../core/utils/path';
import { Icon } from '../icons';

type MatrixRelationFilter = 'all' | 'violations' | 'cycle';

const RELATION_LABEL: Record<MatrixRelation, string> = {
  forward: '正向分层',
  same: '同层依赖',
  reverse: '逆向跨层',
  cycle: '循环边',
};

const FILTER_OPTIONS: { id: MatrixRelationFilter; label: string; tone?: 'violations' | 'cycle' }[] = [
  { id: 'all', label: '全部边' },
  { id: 'violations', label: '逆向与循环', tone: 'violations' },
  { id: 'cycle', label: '仅循环', tone: 'cycle' },
];

const FILTER_LABEL: Record<MatrixRelationFilter, string> = {
  all: '全部边',
  violations: '逆向与循环',
  cycle: '仅循环',
};

function matchesRelationFilter(relation: MatrixRelation, filter: MatrixRelationFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'violations') return relation === 'reverse' || relation === 'cycle';
  return relation === 'cycle';
}

const RELATION_PRIORITY: Record<MatrixRelation, number> = {
  cycle: 0,
  reverse: 1,
  same: 2,
  forward: 3,
};

export interface DependencyMatrixViewProps {
  graph: ArchitectureGraph;
  findings: Finding[];
  selectedPath: string | null;
  onFocusFile: (path: string) => void;
  onOpenSource: (path: string, line?: number) => void;
  onSimulateEdge: (cell: MatrixCell) => void;
  onOpenCapsule: (path: string) => void;
  onCopyMermaid?: () => void;
}

/** 深石墨光学依赖结构矩阵（DSM）：行=调用方、列=被依赖方，直观暴露逆向跨层与循环依赖块。 */
export function DependencyMatrixView({
  graph,
  findings,
  selectedPath,
  onFocusFile,
  onOpenSource,
  onSimulateEdge,
  onOpenCapsule,
  onCopyMermaid,
}: DependencyMatrixViewProps) {
  const matrix = useMemo(() => buildDependencyMatrix(graph, findings, 28), [graph, findings]);
  const [hovered, setHovered] = useState<{ row: number; col: number } | null>(null);
  const [pickedEdgeId, setPickedEdgeId] = useState<string | null>(null);
  const [relationFilter, setRelationFilter] = useState<MatrixRelationFilter>('all');

  const filterCounts = useMemo<Record<MatrixRelationFilter, number>>(() => {
    let violations = 0;
    let cycle = 0;
    for (const cell of matrix.cells) {
      if (cell.relation === 'cycle') {
        cycle += 1;
        violations += 1;
      } else if (cell.relation === 'reverse') {
        violations += 1;
      }
    }
    return {
      all: matrix.cells.length,
      violations,
      cycle,
    };
  }, [matrix.cells]);

  const visibleCells = useMemo(
    () => matrix.cells.filter((cell) => matchesRelationFilter(cell.relation, relationFilter)),
    [matrix.cells, relationFilter],
  );

  const defaultCell = useMemo(() => {
    if (visibleCells.length === 0) return null;
    const sorted = [...visibleCells].sort(
      (a, b) =>
        RELATION_PRIORITY[a.relation] - RELATION_PRIORITY[b.relation] ||
        a.fromIndex - b.fromIndex ||
        a.toIndex - b.toIndex,
    );
    return sorted[0];
  }, [visibleCells]);

  const activeCell = useMemo(() => {
    if (hovered) {
      const under = matrix.cellMap.get(`${hovered.row}:${hovered.col}`);
      if (under && matchesRelationFilter(under.relation, relationFilter)) return under;
    }
    if (pickedEdgeId) {
      const picked = visibleCells.find((item) => item.edgeId === pickedEdgeId);
      if (picked) return picked;
    }
    return defaultCell;
  }, [hovered, pickedEdgeId, matrix.cellMap, visibleCells, defaultCell, relationFilter]);

  if (matrix.rows.length === 0) {
    return (
      <div className="dsm-bench dsm-empty" role="region" aria-label="依赖结构矩阵">
        <p>当前项目没有可构建矩阵的文件节点。</p>
      </div>
    );
  }

  return (
    <div className="dsm-bench" role="region" aria-label="依赖结构矩阵">
      <div className="dsm-bar">
        <div className="dsm-metrics">
          <span>
            分层纯净度 <b className="mono">{matrix.layerPurity}%</b>
          </span>
          <span>
            逆向跨层 <b className={`mono${matrix.reverseCount > 0 ? ' tone-reverse' : ''}`}>{matrix.reverseCount}</b>
          </span>
          <span>
            循环边 <b className={`mono${matrix.cycleEdgeCount > 0 ? ' tone-cycle' : ''}`}>{matrix.cycleEdgeCount}</b>
          </span>
          <span>
            耦合密度 <b className="mono">{matrix.couplingDensity}%</b>
          </span>
          {matrix.hiddenFiles > 0 && (
            <span className="dsm-trimmed">
              展示核心 {matrix.rows.length} / {matrix.totalFiles} 文件
            </span>
          )}
        </div>
        <div className="dsm-filter" role="group" aria-label="按依赖性质筛选矩阵边">
          {FILTER_OPTIONS.map((option) => {
            const count = filterCounts[option.id];
            const active = relationFilter === option.id;
            return (
              <button
                key={option.id}
                type="button"
                className={[
                  'dsm-filter-btn',
                  active ? 'on' : '',
                  option.tone ? `tone-${option.tone}` : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                aria-pressed={active}
                onClick={() => setRelationFilter(option.id)}
              >
                <span>{option.label}</span>
                {count > 0 && <span className="dsm-filter-count mono">{count}</span>}
              </button>
            );
          })}
        </div>
        <ul className="dsm-legend" aria-label="矩阵颜色编码">
          <li>
            <i className="dsm-swatch rel-forward" aria-hidden="true" />
            正向分层
          </li>
          <li>
            <i className="dsm-swatch rel-same" aria-hidden="true" />
            同层依赖
          </li>
          <li>
            <i className="dsm-swatch rel-reverse" aria-hidden="true" />
            逆向跨层
          </li>
          <li>
            <i className="dsm-swatch rel-cycle" aria-hidden="true" />
            循环边
          </li>
        </ul>
      </div>

      {relationFilter !== 'all' && visibleCells.length === 0 && (
        <div className="dsm-filter-note" role="status">
          <span>当前筛选「{FILTER_LABEL[relationFilter]}」下暂无匹配依赖边，矩阵行列坐标已保持不变。</span>
          <button type="button" className="dsm-btn" onClick={() => setRelationFilter('all')}>
            显示全部边
          </button>
        </div>
      )}

      <div className="dsm-scroll" onMouseLeave={() => setHovered(null)}>
        <table className="dsm-table" aria-label="文件依赖结构矩阵（行调用列）">
          <thead>
            <tr>
              <th scope="col" className="dsm-corner">
                行：调用方 · 列：被依赖
              </th>
              {matrix.rows.map((col) => {
                const colActive = hovered?.col === col.index || selectedPath === col.path;
                return (
                  <th
                    key={col.id}
                    scope="col"
                    className={`dsm-col-head layer-${col.layer}${colActive ? ' active' : ''}`}
                    title={`${String(col.index + 1).padStart(2, '0')} ${col.path}（${LAYER_LABEL[col.layer]} · 被引 ${col.fanIn}）`}
                  >
                    <button
                      type="button"
                      className="dsm-col-btn mono"
                      onMouseEnter={() => setHovered({ row: -1, col: col.index })}
                      onClick={() => onFocusFile(col.path)}
                    >
                      {String(col.index + 1).padStart(2, '0')}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {matrix.rows.map((row, rowIdx) => {
              const rowActive = hovered?.row === row.index || selectedPath === row.path;
              const isLayerStart = rowIdx > 0 && matrix.rows[rowIdx - 1].layer !== row.layer;
              return (
                <tr
                  key={row.id}
                  className={[rowActive ? 'row-active' : '', isLayerStart ? 'layer-break' : '']
                    .filter(Boolean)
                    .join(' ') || undefined}
                >
                  <th scope="row" className={`dsm-row-head layer-${row.layer}`}>
                    <button
                      type="button"
                      className={`dsm-row-btn${selectedPath === row.path ? ' selected' : ''}`}
                      title={`${row.path}（${LAYER_LABEL[row.layer]} · 被引 ${row.fanIn} / 依赖 ${row.fanOut}）`}
                      onMouseEnter={() => setHovered({ row: row.index, col: -1 })}
                      onClick={() => onFocusFile(row.path)}
                    >
                      <span className="dsm-idx mono">{String(row.index + 1).padStart(2, '0')}</span>
                      <span className={`dsm-layer-bar layer-${row.layer}`} aria-hidden="true" />
                      <span className="dsm-name mono">{basename(row.path)}</span>
                      {row.worstSeverity && (
                        <span
                          className={`dsm-risk-dot sev-${row.worstSeverity}`}
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  </th>
                  {matrix.rows.map((col) => {
                    const isDiag = row.index === col.index;
                    const rawCell = isDiag ? undefined : matrix.cellMap.get(`${row.index}:${col.index}`);
                    const cell =
                      rawCell && matchesRelationFilter(rawCell.relation, relationFilter) ? rawCell : undefined;
                    const cross = hovered?.row === row.index || hovered?.col === col.index;
                    const isPicked = Boolean(cell && activeCell?.edgeId === cell.edgeId);

                    if (isDiag) {
                      return (
                        <td key={col.id} className="dsm-td diag" aria-hidden="true">
                          <span className="dsm-diag-mark">·</span>
                        </td>
                      );
                    }

                    if (!cell) {
                      return (
                        <td
                          key={col.id}
                          className={`dsm-td empty${cross ? ' cross' : ''}`}
                          onMouseEnter={() => setHovered({ row: row.index, col: col.index })}
                        />
                      );
                    }

                    return (
                      <td
                        key={col.id}
                        className={`dsm-td has-edge${cross ? ' cross' : ''}`}
                        onMouseEnter={() => setHovered({ row: row.index, col: col.index })}
                      >
                        <button
                          type="button"
                          className={`dsm-cell rel-${cell.relation}${isPicked ? ' picked' : ''}`}
                          aria-label={`${cell.fromPath} 第 ${cell.line} 行依赖 ${cell.toPath}（${RELATION_LABEL[cell.relation]}）`}
                          title={`${cell.fromPath}:${cell.line} → ${cell.toPath}（${RELATION_LABEL[cell.relation]}）`}
                          onFocus={() => setHovered({ row: row.index, col: col.index })}
                          onClick={() => {
                            setPickedEdgeId(cell.edgeId);
                            onFocusFile(cell.fromPath);
                          }}
                        >
                          <span className="dsm-cell-mark" aria-hidden="true" />
                        </button>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="dsm-readout">
        {activeCell ? (
          <>
            <div className="dsm-readout-info">
              <span className={`dsm-rel-tag rel-${activeCell.relation}`}>
                {RELATION_LABEL[activeCell.relation]}
              </span>
              <code className="dsm-edge-path mono">
                {activeCell.fromPath}:{activeCell.line} → {activeCell.toPath}
              </code>
              <span className="dsm-edge-meta">
                {LAYER_LABEL[activeCell.fromLayer]} → {LAYER_LABEL[activeCell.toLayer]}
                {activeCell.symbols.length > 0 ? ` · 引入 ${activeCell.symbols.slice(0, 3).join(', ')}` : ''}
              </span>
            </div>
            <div className="dsm-readout-actions">
              <button
                type="button"
                className="dsm-btn"
                onClick={() => onOpenSource(activeCell.fromPath, activeCell.line)}
              >
                查看导入行
              </button>
              <button
                type="button"
                className="dsm-btn"
                onClick={() => onSimulateEdge(activeCell)}
              >
                <Icon name="flask" size={13} />
                推演断开
              </button>
              {onCopyMermaid && (
                <button
                  type="button"
                  className="dsm-btn"
                  title="复制确定性 Mermaid 架构流程图代码"
                  onClick={onCopyMermaid}
                >
                  <Icon name="architecture" size={13} />
                  复制 Mermaid
                </button>
              )}
              <button
                type="button"
                className="dsm-btn accent"
                onClick={() => onOpenCapsule(activeCell.fromPath)}
              >
                TRAE 上下文包
              </button>
            </div>
          </>
        ) : (
          <>
            <span className="dsm-edge-meta">
              {relationFilter !== 'all' && matrix.cells.length > 0
                ? `当前筛选「${FILTER_LABEL[relationFilter]}」下无匹配依赖边，切回全部边或点击左侧文件行可查看影响面。`
                : '当前文件之间无直接内部导入边，点击左侧任意文件行可查看影响面。'}
            </span>
            {onCopyMermaid && (
              <div className="dsm-readout-actions">
                <button
                  type="button"
                  className="dsm-btn"
                  title="复制确定性 Mermaid 架构流程图代码"
                  onClick={onCopyMermaid}
                >
                  <Icon name="architecture" size={13} />
                  复制 Mermaid
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
