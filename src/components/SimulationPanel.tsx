import { useEffect, useMemo, useState } from 'react';
import { recommendCycleBreaks } from '../core/graph/cycleBreak';
import { simulateChange } from '../core/graph/simulate';
import type { SimulationChange, SimulationResult } from '../core/graph/simulate';
import { LAYER_LABEL, LAYER_ORDER } from '../core/types';
import type { LayerId } from '../core/types';
import { basename } from '../core/utils/path';
import { useAppStore } from '../state/store';
import { OverlayShell } from './OverlayShell';

type SimulationMode = 'remove-node' | 'isolate-file' | 'move-layer' | 'remove-edge';

const MODES: { id: SimulationMode; label: string }[] = [
  { id: 'remove-node', label: '移除模块' },
  { id: 'isolate-file', label: '隔离文件' },
  { id: 'move-layer', label: '调整层级' },
  { id: 'remove-edge', label: '断开依赖' },
];

function shortPath(id: string): string {
  return id.replace(/^file:/, '').replace(/^pkg:/, 'pkg · ');
}

/**
 * 架构推演沙盘：只对当前真实图谱做「如果……会怎样」的图结构推演。
 * 结果带 simulated 标记，绝不写回健康分、扫描结果或历史快照。
 */
export function SimulationPanel() {
  const graph = useAppStore((state) => state.graph);
  const selectedPath = useAppStore((state) => state.selectedPath);
  const simulationSeed = useAppStore((state) => state.simulationSeed);
  const focusNode = useAppStore((state) => state.focusNode);
  const openSource = useAppStore((state) => state.openSource);
  const setOverlay = useAppStore((state) => state.setOverlay);

  const [mode, setMode] = useState<SimulationMode>(simulationSeed?.mode ?? 'remove-node');
  const [layer, setLayer] = useState<LayerId>('logic');
  const [edgeId, setEdgeId] = useState(simulationSeed?.edgeId ?? '');
  const [result, setResult] = useState<SimulationResult | null>(null);

  const activePath = selectedPath ?? simulationSeed?.path ?? null;
  const node = graph.nodes.find((item) => item.kind === 'file' && item.path === activePath) ?? null;
  const edges = useMemo(
    () => graph.edges.filter((edge) => edge.from === `file:${activePath}` || edge.to === `file:${activePath}`),
    [graph.edges, activePath],
  );
  const selectedEdge = edges.find((edge) => edge.id === edgeId) ?? edges[0] ?? null;
  const cycleBreaks = useMemo(() => recommendCycleBreaks(graph), [graph]);

  // 外部传入预填种子（例如从「推演拆环」进入）时，自动选中边并给出推演结果。
  useEffect(() => {
    if (!simulationSeed) return;
    setMode(simulationSeed.mode);
    if (simulationSeed.edgeId) {
      setEdgeId(simulationSeed.edgeId);
      const seededEdge = graph.edges.find((item) => item.id === simulationSeed.edgeId);
      if (seededEdge && simulationSeed.mode === 'remove-edge') {
        setResult(simulateChange(graph, { kind: 'remove-edge', from: seededEdge.from, to: seededEdge.to }));
        return;
      }
    }
    setResult(null);
  }, [simulationSeed, graph]);

  useEffect(() => {
    if (simulationSeed?.edgeId && simulationSeed.edgeId === edgeId && simulationSeed.mode === mode) return;
    setResult(null);
  }, [mode, activePath, layer, edgeId, simulationSeed]);

  const run = () => {
    if (!node) return;
    let change: SimulationChange;
    if (mode === 'remove-node') change = { kind: 'remove-node', path: node.path };
    else if (mode === 'isolate-file') change = { kind: 'isolate-file', path: node.path };
    else if (mode === 'move-layer') change = { kind: 'move-layer', path: node.path, layer };
    else {
      if (!selectedEdge) return;
      change = { kind: 'remove-edge', from: selectedEdge.from, to: selectedEdge.to };
    }
    setResult(simulateChange(graph, change));
  };

  const applyCycleBreak = (fromPath: string, targetEdgeId: string) => {
    focusNode(fromPath);
    setMode('remove-edge');
    setEdgeId(targetEdgeId);
    const targetEdge = graph.edges.find((item) => item.id === targetEdgeId);
    if (targetEdge) {
      setResult(simulateChange(graph, { kind: 'remove-edge', from: targetEdge.from, to: targetEdge.to }));
    }
  };

  const disabled =
    !node || (mode === 'remove-edge' && edges.length === 0) || (mode === 'move-layer' && node.layer === layer);

  return (
    <OverlayShell
      title="架构推演沙盘"
      caption="基于当前真实图谱做假设推演；结果带「模拟」标记，不修改扫描结果、健康分或历史快照。"
      wide
      onClose={() => setOverlay('none')}
    >
      <div className="sim-panel">
        <div className="sim-context">
          <span className="view-kicker">推演对象</span>
          {node ? (
            <>
              <span className="path" title={node.path}>
                {node.path}
              </span>
              <span className="sim-layer">{LAYER_LABEL[node.layer]}</span>
            </>
          ) : (
            <span className="sim-empty-inline">先在架构画布中选择一个文件节点，或在下方载入推荐拆环边。</span>
          )}
        </div>

        {cycleBreaks.length > 0 && (
          <div className="sim-cycle-picks" aria-label="推荐拆环边">
            <span className="view-kicker">推荐拆环</span>
            {cycleBreaks.slice(0, 3).map((rec) => (
              <button
                key={rec.edgeId}
                className="tool-btn"
                type="button"
                title={rec.reason}
                onClick={() => applyCycleBreak(rec.fromPath, rec.edgeId)}
              >
                断开 {basename(rec.fromPath)} → {basename(rec.toPath)}（环 {rec.cycleDelta}）
              </button>
            ))}
          </div>
        )}

        <div className="sim-modes" role="tablist" aria-label="推演类型">
          {MODES.map((item) => (
            <button
              key={item.id}
              className={`sim-mode${mode === item.id ? ' active' : ''}`}
              type="button"
              role="tab"
              aria-selected={mode === item.id}
              onClick={() => setMode(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        {mode === 'move-layer' && (
          <label className="sim-field">
            <span>目标层级</span>
            <select value={layer} onChange={(event) => setLayer(event.target.value as LayerId)}>
              {LAYER_ORDER.filter((item) => item !== node?.layer).map((item) => (
                <option key={item} value={item}>
                  {LAYER_LABEL[item]}
                </option>
              ))}
            </select>
          </label>
        )}

        {mode === 'remove-edge' && (
          <label className="sim-field">
            <span>选择依赖边</span>
            <select value={selectedEdge?.id ?? ''} onChange={(event) => setEdgeId(event.target.value)}>
              {edges.length === 0 && <option value="">该文件没有直接依赖边</option>}
              {edges.map((edge) => (
                <option key={edge.id} value={edge.id}>
                  {shortPath(edge.from)} → {shortPath(edge.to)}
                </option>
              ))}
            </select>
          </label>
        )}

        <div className="sim-run">
          <span className="sim-badge">
            <i aria-hidden="true" />
            模拟推演 · 不影响真实扫描
          </span>
          <button className="btn primary" type="button" disabled={disabled} onClick={run}>
            运行推演
            <span className="btn-arrow" aria-hidden="true">
              →
            </span>
          </button>
        </div>

        {result ? (
          <>
            <div className="sim-grid">
              <div>
                <span>受影响文件</span>
                <strong className="mono">{result.affectedFiles.length}</strong>
              </div>
              <div>
                <span>断裂导入</span>
                <strong className="mono">{result.brokenImports.length}</strong>
              </div>
              <div>
                <span>移除边</span>
                <strong className="mono">{result.removedEdges}</strong>
              </div>
              <div>
                <span>环分量变化</span>
                <strong className="mono">
                  {result.cycleDelta > 0 ? '+' : ''}
                  {result.cycleDelta}
                </strong>
              </div>
            </div>

            {result.affectedFiles.length > 0 && (
              <section>
                <h3>受影响文件</h3>
                <ul className="sim-list">
                  {result.affectedFiles.slice(0, 8).map((path) => (
                    <li key={path}>
                      <button className="sim-file-link mono" type="button" onClick={() => openSource(path)}>
                        {path}
                      </button>
                      <span>{result.brokenImports.includes(path) ? 'import 断裂' : '依赖受影响'}</span>
                    </li>
                  ))}
                  {result.affectedFiles.length > 8 && (
                    <li>
                      <span>另有 {result.affectedFiles.length - 8} 个文件</span>
                    </li>
                  )}
                </ul>
              </section>
            )}

            {result.riskPropagation.length > 0 && (
              <section>
                <h3>风险传播路径</h3>
                <ul className="sim-list">
                  {result.riskPropagation.map((path) => (
                    <li key={path}>
                      <button className="sim-file-link mono" type="button" onClick={() => openSource(path)}>
                        {path}
                      </button>
                      <span>沿依赖方向可达</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <div className="sim-notes">
              {result.notes.map((note) => (
                <p key={note}>{note}</p>
              ))}
            </div>
          </>
        ) : (
          <div className="sim-empty">
            选择推演类型后运行，系统会基于当前真实依赖图计算受影响文件、断裂导入、环分量变化与风险传播路径。
          </div>
        )}
      </div>
    </OverlayShell>
  );
}
