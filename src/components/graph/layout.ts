import type { ArchitectureNode, LayerId } from '../../core/types';
import { LAYER_ORDER } from '../../core/types';

export interface LayoutNode {
  node: ArchitectureNode;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Layout {
  nodes: LayoutNode[];
  byId: Map<string, LayoutNode>;
  contentHeight: number;
  colWidth: number;
  nodeWidth: number;
  /** 跨越中间层的长边可走的水平通道（y 坐标），键为 `${左列}-${右列}`。 */
  crossingRows: Map<string, number[]>;
}

export const NODE_HEIGHT = 42;
const NODE_GAP = 17;
const START_Y = 42;

/** 四列分层布局：每列一个架构层，节点按输入顺序纵向堆叠并垂直居中。 */
export function computeLayout(nodes: ArchitectureNode[], width: number, height: number): Layout {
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

  // 长边只在中间层节点之间的空隙里穿过，避免压住节点文字。
  const crossingRows = new Map<string, number[]>();
  for (let left = 0; left < LAYER_ORDER.length - 2; left += 1) {
    for (let right = left + 2; right < LAYER_ORDER.length; right += 1) {
      const between = laidOut
        .filter((item) => item.x > (left + 1) * colWidth && item.x < right * colWidth)
        .sort((a, b) => a.y - b.y);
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

/** 依赖边的 SVG 路径：跨层长边走通道折线，同列边走侧弧，其余为贝塞尔曲线。 */
export function edgePath(from: LayoutNode, to: LayoutNode, layout: Layout): string {
  const a = LAYER_ORDER.indexOf(from.node.layer);
  const b = LAYER_ORDER.indexOf(to.node.layer);
  const lanes = layout.crossingRows.get(`${Math.min(a, b)}-${Math.max(a, b)}`);
  if (lanes?.length) {
    const sign = a < b ? 1 : -1;
    const start = from.x + (sign > 0 ? from.w : 0);
    const end = to.x + (sign > 0 ? 0 : to.w);
    const shoulder = (sign * (layout.colWidth - layout.nodeWidth)) / 2;
    const y1 = from.y + from.h / 2;
    const y2 = to.y + to.h / 2;
    const midpoint = (y1 + y2) / 2;
    const lane = lanes.reduce((best, y) => (Math.abs(y - midpoint) < Math.abs(best - midpoint) ? y : best));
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

/** 节点文字截断上限：Geist 600 11px 文件名约 5.9px/字符，等宽元信息 6px/字符，两侧各留 9px。 */
export function labelLimits(width: number): { name: number; meta: number } {
  return {
    name: Math.max(6, Math.min(34, Math.floor((width - 18) / 5.9))),
    meta: Math.max(6, Math.floor((width - 18) / 6)),
  };
}
