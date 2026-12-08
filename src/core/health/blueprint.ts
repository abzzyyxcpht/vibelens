import type { ArchitectureGraph, ArchitectureNode, LayerId } from '../types';
import { LAYER_CODE, LAYER_LABEL, LAYER_ORDER } from '../types';

const SANS = "'Segoe UI', 'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', sans-serif";
const MONO = "'Cascadia Mono', 'Consolas', 'SFMono-Regular', 'Menlo', monospace";
const PAPER = '#FAF9F5';
const PANEL = '#FFFEFB';
const INK = '#1E1F1C';
const INK3 = '#7A7C73';
const LINE = '#DAD6CA';
const LINE_STRONG = '#BFBAAC';
const INDIGO = '#2E4A7D';

const NODE_W = 216;
const NODE_H = 26;
const NODE_GAP = 10;
const COL_GAP = 56;
const MARGIN_X = 56;
const START_Y = 116;

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `…${text.slice(text.length - max + 1)}`;
}

interface Placed {
  node: ArchitectureNode;
  x: number;
  y: number;
}

export interface BlueprintInput {
  label: string;
  graph: ArchitectureGraph;
}

/** 纯字符串 SVG：画布蓝图导出，不含任何 UI 控件与交互态。 */
export function renderBlueprintSvg(input: BlueprintInput): string {
  const byLayer: Record<LayerId, ArchitectureNode[]> = { ui: [], logic: [], data: [], external: [] };
  for (const node of input.graph.nodes) byLayer[node.layer].push(node);
  for (const layer of LAYER_ORDER) {
    byLayer[layer].sort((a, b) => a.path.localeCompare(b.path));
  }

  const maxRows = Math.max(1, ...LAYER_ORDER.map((layer) => byLayer[layer].length));
  const width = MARGIN_X * 2 + LAYER_ORDER.length * NODE_W + (LAYER_ORDER.length - 1) * COL_GAP;
  const height = START_Y + maxRows * (NODE_H + NODE_GAP) + 64;

  const placed = new Map<string, Placed>();
  LAYER_ORDER.forEach((layer, column) => {
    byLayer[layer].forEach((node, row) => {
      placed.set(node.id, {
        node,
        x: MARGIN_X + column * (NODE_W + COL_GAP),
        y: START_Y + row * (NODE_H + NODE_GAP),
      });
    });
  });

  const edges = input.graph.edges
    .map((edge) => {
      const from = placed.get(edge.from);
      const to = placed.get(edge.to);
      if (!from || !to) return '';
      const x1 = from.x + NODE_W;
      const y1 = from.y + NODE_H / 2;
      const x2 = to.x;
      const y2 = to.y + NODE_H / 2;
      const backward = x2 <= x1;
      const offset = Math.max(24, Math.abs(x2 - x1) * 0.32);
      const path = backward
        ? `M ${x1} ${y1} C ${x1 + offset} ${y1 - 44}, ${x2 - offset} ${y2 + 44}, ${x2} ${y2}`
        : `M ${x1} ${y1} C ${x1 + offset} ${y1}, ${x2 - offset} ${y2}, ${x2} ${y2}`;
      return `<path d="${path}" fill="none" stroke="${backward ? LINE : LINE_STRONG}" stroke-width="1" ${backward ? 'stroke-dasharray="3 3"' : ''} />`;
    })
    .join('');

  const nodes = [...placed.values()]
    .map(({ node, x, y }) => {
      const isPackage = node.kind === 'package';
      const label = truncate(isPackage ? `pkg:${node.path}` : node.path, 30);
      return `<g>
      <rect x="${x}" y="${y}" width="${NODE_W}" height="${NODE_H}" fill="${PANEL}" stroke="${isPackage ? LINE_STRONG : LINE}" stroke-width="1" ${isPackage ? 'stroke-dasharray="4 3"' : ''} rx="2" />
      <text x="${x + 10}" y="${y + 17}" font-family="${MONO}" font-size="9.5" fill="${INK}">${escapeXml(label)}</text>
      <text x="${x + NODE_W - 8}" y="${y + 17}" text-anchor="end" font-family="${MONO}" font-size="8.5" fill="${INK3}">${isPackage ? 'PKG' : `${node.loc}L`}</text>
    </g>`;
    })
    .join('');

  const headers = LAYER_ORDER.map((layer, column) => {
    const x = MARGIN_X + column * (NODE_W + COL_GAP);
    return `<text x="${x}" y="86" font-family="${MONO}" font-size="9.5" letter-spacing="0.14em" fill="${INK3}">${LAYER_CODE[layer]} · ${escapeXml(
      LAYER_LABEL[layer],
    )} / ${byLayer[layer].length}</text>
    <line x1="${x}" y1="94" x2="${x + NODE_W}" y2="94" stroke="${LINE_STRONG}" stroke-width="1" />`;
  }).join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="架构蓝图">
  <rect width="${width}" height="${height}" fill="${PAPER}" />
  <defs>
    <pattern id="blueprint-grid" width="16" height="16" patternUnits="userSpaceOnUse">
      <circle cx="1" cy="1" r="0.6" fill="${LINE}" />
    </pattern>
  </defs>
  <rect width="${width}" height="${height}" fill="url(#blueprint-grid)" opacity="0.5" />

  <text x="${MARGIN_X}" y="42" font-family="${MONO}" font-size="9.5" letter-spacing="0.18em" fill="${INK3}">VIBELENS · ARCHITECTURE BLUEPRINT</text>
  <text x="${MARGIN_X}" y="70" font-family="${SANS}" font-size="20" font-weight="600" fill="${INK}">${escapeXml(
    truncate(input.label, 40),
  )}</text>
  <text x="${width - MARGIN_X}" y="42" text-anchor="end" font-family="${MONO}" font-size="9" fill="${INK3}">${input.graph.nodes.length} NODES · ${input.graph.edges.length} EDGES · ${input.graph.cycleComponentCount} SCC</text>
  <text x="${width - MARGIN_X}" y="70" text-anchor="end" font-family="${MONO}" font-size="9" fill="${INK3}">DETERMINISTIC AST GRAPH · NO SOURCE UPLOAD</text>
  <line x1="${MARGIN_X}" y1="96" x2="${width - MARGIN_X}" y2="96" stroke="${LINE}" stroke-width="1" />

  ${headers}
  ${edges}
  ${nodes}

  <line x1="${MARGIN_X}" y1="${height - 40}" x2="${width - MARGIN_X}" y2="${height - 40}" stroke="${LINE}" stroke-width="1" />
  <text x="${MARGIN_X}" y="${height - 22}" font-family="${MONO}" font-size="8.5" fill="${INK3}">实线 = 正向依赖 · 虚线 = 反向或包依赖</text>
  <text x="${width - MARGIN_X}" y="${height - 22}" text-anchor="end" font-family="${MONO}" font-size="8.5" fill="${INK3}">${INDIGO.toUpperCase()} · VIBELENS</text>
</svg>`;
}
