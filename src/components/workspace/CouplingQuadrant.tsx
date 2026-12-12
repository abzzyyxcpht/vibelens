import { useMemo, useState } from 'react';
import { buildCouplingPoints, type CouplingPoint } from '../../core/health/composition';
import { LAYER_LABEL, SEVERITY_LABEL, type ArchitectureGraph, type Finding } from '../../core/types';
import { basename } from '../../core/utils/path';

export interface CouplingQuadrantProps {
  graph: ArchitectureGraph;
  findings: Finding[];
  onSelectFile: (path: string) => void;
}

/** 纯 SVG 耦合 × 风险光学象限图：横轴扇出（依赖外部数）、纵轴扇入（被引用数）、面积反映代码规模。 */
export function CouplingQuadrant({ graph, findings, onSelectFile }: CouplingQuadrantProps) {
  const summary = useMemo(() => buildCouplingPoints(graph, findings), [graph, findings]);
  const [focused, setFocused] = useState<CouplingPoint | null>(null);

  if (summary.points.length === 0) {
    return <p className="empty-line">当前项目没有可绘制耦合象限的文件节点。</p>;
  }

  const active = focused ?? summary.points[0];
  const width = 460;
  const height = 226;
  const padL = 42;
  const padR = 18;
  const padT = 22;
  const padB = 34;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const toX = (fanOut: number) => padL + (fanOut / summary.maxFanOut) * innerW;
  const toY = (fanIn: number) => padT + (1 - fanIn / summary.maxFanIn) * innerH;
  const hubX = toX(summary.hubFanOut);
  const hubY = toY(summary.hubFanIn);
  const maxLoc = Math.max(40, ...summary.points.map((item) => item.loc));

  const toneClass = (point: CouplingPoint) => {
    if (point.worstSeverity === 'blocker') return 'quad-dot blocker';
    if (point.worstSeverity === 'warning') return 'quad-dot warning';
    return 'quad-dot clean';
  };

  return (
    <div className="quad-wrap">
      <div className="quad-meta">
        <span>横轴：依赖数（扇出） · 纵轴：被引数（扇入） · 半径：代码行</span>
        <span className="mono">枢纽模块 {summary.hubCount}</span>
      </div>
      <svg
        className="quad-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="group"
        aria-label="模块耦合与风险象限散点图"
      >
        <rect className="quad-hub-zone" x={hubX} y={padT} width={width - padR - hubX} height={hubY - padT} />
        <line className="quad-axis" x1={padL} y1={padT + innerH} x2={width - padR} y2={padT + innerH} />
        <line className="quad-axis" x1={padL} y1={padT} x2={padL} y2={padT + innerH} />
        <line className="quad-guide" x1={hubX} y1={padT} x2={hubX} y2={padT + innerH} />
        <line className="quad-guide" x1={padL} y1={hubY} x2={width - padR} y2={hubY} />
        <text className="quad-zone-label" x={width - padR - 4} y={padT + 13} textAnchor="end">
          核心枢纽 · 谨慎改动
        </text>
        <text className="quad-tick" x={padL - 8} y={padT + 4} textAnchor="end">
          {summary.maxFanIn}
        </text>
        <text className="quad-tick" x={padL - 8} y={padT + innerH + 3} textAnchor="end">
          0
        </text>
        <text className="quad-tick" x={width - padR} y={height - 10} textAnchor="end">
          扇出 {summary.maxFanOut}
        </text>
        <text className="quad-tick" x={padL} y={height - 10} textAnchor="start">
          扇出 0
        </text>
        {summary.points.slice(0, 60).map((point) => {
          const cx = toX(point.fanOut);
          const cy = toY(point.fanIn);
          const r = 4.2 + Math.min(5.2, Math.sqrt(point.loc / maxLoc) * 5.2);
          const isActive = active.path === point.path;
          return (
            <g
              key={point.path}
              className={`quad-node${isActive ? ' active' : ''}`}
              role="button"
              tabIndex={0}
              aria-label={`${point.path}，扇入 ${point.fanIn}，扇出 ${point.fanOut}，${point.riskCount} 条风险`}
              onMouseEnter={() => setFocused(point)}
              onFocus={() => setFocused(point)}
              onClick={() => onSelectFile(point.path)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  onSelectFile(point.path);
                }
              }}
            >
              <title>
                {point.path} · 扇入 {point.fanIn} / 扇出 {point.fanOut} · {point.loc} 行 · {point.riskCount} 风险
              </title>
              <circle className={toneClass(point)} cx={cx} cy={cy} r={isActive ? r + 1.5 : r} />
            </g>
          );
        })}
      </svg>
      <ul className="quad-legend" aria-label="象限颜色图例">
        <li><i className="blocker" aria-hidden="true" />阻断</li>
        <li><i className="warning" aria-hidden="true" />警示</li>
        <li><i className="clean" aria-hidden="true" />无风险</li>
      </ul>
      <div className="quad-readout">
        <div>
          <strong className="mono">{basename(active.path)}</strong>
          <span>
            {LAYER_LABEL[active.layer]} · 扇入 {active.fanIn} / 扇出 {active.fanOut} · {active.loc} 行
            {active.worstSeverity ? ` · ${SEVERITY_LABEL[active.worstSeverity]}（${active.riskCount}）` : ' · 无静态风险'}
          </span>
        </div>
        <button type="button" className="text-btn" onClick={() => onSelectFile(active.path)}>
          架构定位 →
        </button>
      </div>
    </div>
  );
}
