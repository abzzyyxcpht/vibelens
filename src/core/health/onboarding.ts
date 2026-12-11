import { recommendCycleBreaks, type CycleBreakRecommendation } from '../graph/cycleBreak';
import type {
  ArchitectureGraph,
  DependencyRef,
  Ecosystem,
  Finding,
  LayerId,
  ParsedFile,
  SourceFile,
} from '../types';
import { LAYER_LABEL, LAYER_ORDER } from '../types';

export interface ReadingStep {
  path: string;
  layer: LayerId;
  role: '应用入口' | '核心枢纽' | '边界模块' | '高风险靶点';
  reason: string;
  loc: number;
  fanIn: number;
  fanOut: number;
  blockers: number;
}

export interface RouteEntry {
  method: string;
  path: string;
  file: string;
  line: number;
}

export interface EndpointEntry {
  method: string;
  url: string;
  file: string;
  line: number;
}

export interface OnboardingBrief {
  label: string;
  totalFiles: number;
  totalLoc: number;
  totalEdges: number;
  cycles: number;
  layerStats: Record<LayerId, { files: number; loc: number; edges: number }>;
  ecosystems: { ecosystem: Ecosystem; count: number }[];
  readingOrder: ReadingStep[];
  routes: RouteEntry[];
  endpoints: EndpointEntry[];
  cycleBreaks: CycleBreakRecommendation[];
}

export interface OnboardingInput {
  label: string;
  files: SourceFile[];
  parsed: ParsedFile[];
  graph: ArchitectureGraph;
  dependencies: DependencyRef[];
  findings: Finding[];
}

function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/**
 * 纯函数：基于真实 AST、依赖图、路由/端点与规则结果生成代码导读图谱。
 * 零模型调用、100% 确定性，用于帮助学习与科研开发者快速读懂陌生的代码库。
 */
export function buildOnboardingBrief(input: OnboardingInput): OnboardingBrief {
  const { label, files, parsed, graph, dependencies, findings } = input;
  const totalLoc = files.reduce((sum, file) => sum + file.content.split(/\r?\n/).length, 0);

  const blockersByFile = new Map<string, number>();
  for (const finding of findings) {
    if (finding.severity !== 'blocker') continue;
    blockersByFile.set(finding.file, (blockersByFile.get(finding.file) ?? 0) + 1);
  }

  const fileNodes = graph.nodes.filter((node) => node.kind === 'file');
  const nodeByPath = new Map(fileNodes.map((node) => [node.path, node]));
  const entrySet = new Set(graph.entryPaths);
  const picked = new Set<string>();
  const readingOrder: ReadingStep[] = [];

  const pushStep = (path: string, role: ReadingStep['role'], reason: string) => {
    if (picked.has(path) || readingOrder.length >= 6) return;
    const node = nodeByPath.get(path);
    if (!node) return;
    picked.add(path);
    readingOrder.push({
      path,
      layer: node.layer,
      role,
      reason,
      loc: node.loc,
      fanIn: node.fanIn,
      fanOut: node.fanOut,
      blockers: blockersByFile.get(path) ?? 0,
    });
  };

  // 1. 优先从应用入口切入（最多取 2 个最具依赖扇出的入口）
  const entries = [...entrySet]
    .map((path) => nodeByPath.get(path))
    .filter((node): node is NonNullable<typeof node> => Boolean(node))
    .sort((a, b) => b.fanOut - a.fanOut || b.loc - a.loc || compareText(a.path, b.path));
  for (const entry of entries.slice(0, 2)) {
    pushStep(entry.path, '应用入口', `启动入口 · 依赖 ${entry.fanOut} 个模块`);
  }

  // 2. 接着看核心枢纽（被引用最多，决定项目骨干）
  const hubs = [...fileNodes]
    .filter((node) => !picked.has(node.path) && node.fanIn >= 2)
    .sort((a, b) => b.fanIn - a.fanIn || b.fanOut - a.fanOut || compareText(a.path, b.path));
  for (const hub of hubs.slice(0, 2)) {
    pushStep(hub.path, '核心枢纽', `被 ${hub.fanIn} 个文件引用 · ${LAYER_LABEL[hub.layer]}`);
  }

  // 3. 接着看关键数据 / 外部边界
  const boundaries = [...fileNodes]
    .filter((node) => !picked.has(node.path) && (node.layer === 'data' || node.layer === 'external'))
    .sort(
      (a, b) =>
        (blockersByFile.get(b.path) ?? 0) - (blockersByFile.get(a.path) ?? 0) ||
        b.fanIn + b.fanOut - (a.fanIn + a.fanOut) ||
        compareText(a.path, b.path),
    );
  for (const item of boundaries.slice(0, 2)) {
    const bCount = blockersByFile.get(item.path) ?? 0;
    pushStep(
      item.path,
      '边界模块',
      `${LAYER_LABEL[item.layer]}${bCount > 0 ? ` · 含 ${bCount} 项阻断` : ` · ${item.loc} 行`}`,
    );
  }

  // 4. 补足高风险靶点（确保阅读清单覆盖最紧迫的缺陷点）
  const risky = [...fileNodes]
    .filter((node) => !picked.has(node.path) && (blockersByFile.get(node.path) ?? 0) > 0)
    .sort(
      (a, b) =>
        (blockersByFile.get(b.path) ?? 0) - (blockersByFile.get(a.path) ?? 0) ||
        b.fanIn - a.fanIn ||
        compareText(a.path, b.path),
    );
  for (const item of risky) {
    if (readingOrder.length >= 6) break;
    const bCount = blockersByFile.get(item.path) ?? 0;
    pushStep(item.path, '高风险靶点', `含 ${bCount} 项阻断 · ${LAYER_LABEL[item.layer]}`);
  }

  // 5. 若仍不足 6 个且项目较小，按连接度补齐剩余代表性源码文件
  if (readingOrder.length < Math.min(6, fileNodes.length)) {
    const rest = [...fileNodes]
      .filter((node) => !picked.has(node.path))
      .sort((a, b) => b.fanIn + b.fanOut - (a.fanIn + a.fanOut) || b.loc - a.loc || compareText(a.path, b.path));
    for (const item of rest) {
      if (readingOrder.length >= 6) break;
      pushStep(item.path, '核心枢纽', `${LAYER_LABEL[item.layer]} · ${item.loc} 行`);
    }
  }

  const routes: RouteEntry[] = [];
  const endpoints: EndpointEntry[] = [];
  for (const file of parsed) {
    for (const route of file.routes ?? []) {
      routes.push({ method: route.method, path: route.path, file: file.path, line: route.line });
    }
    for (const endpoint of file.endpoints ?? []) {
      endpoints.push({ method: endpoint.method, url: endpoint.url, file: file.path, line: endpoint.line });
    }
  }
  routes.sort(
    (a, b) =>
      compareText(a.path, b.path) ||
      compareText(a.method, b.method) ||
      compareText(a.file, b.file) ||
      a.line - b.line,
  );
  endpoints.sort(
    (a, b) =>
      compareText(a.url, b.url) ||
      compareText(a.method, b.method) ||
      compareText(a.file, b.file) ||
      a.line - b.line,
  );

  const ecoCounts = new Map<Ecosystem, number>();
  for (const dep of dependencies) {
    ecoCounts.set(dep.ecosystem, (ecoCounts.get(dep.ecosystem) ?? 0) + 1);
  }
  const ecosystems = (['npm', 'PyPI', 'Go'] as Ecosystem[])
    .filter((eco) => (ecoCounts.get(eco) ?? 0) > 0)
    .map((eco) => ({ ecosystem: eco, count: ecoCounts.get(eco) ?? 0 }));

  return {
    label,
    totalFiles: files.length,
    totalLoc,
    totalEdges: graph.edges.length,
    cycles: graph.cycleComponentCount,
    layerStats: graph.layerStats,
    ecosystems,
    readingOrder,
    routes,
    endpoints,
    cycleBreaks: recommendCycleBreaks(graph),
  };
}

function escapeCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

/** 生成确定性 ARCHITECTURE.md，可直接用于新人导读或作为 TRAE 项目上下文规范。 */
export function renderOnboardingMarkdown(brief: OnboardingBrief): string {
  const layerRows = LAYER_ORDER.map((layer) => {
    const stat = brief.layerStats[layer];
    return `| ${LAYER_LABEL[layer]} | ${stat.files} | ${stat.loc} | ${stat.edges} |`;
  }).join('\n');

  const readingRows = brief.readingOrder
    .map(
      (step, index) =>
        `| ${String(index + 1).padStart(2, '0')} | \`${step.path}\` | ${step.role} | ${LAYER_LABEL[step.layer]} | ${escapeCell(step.reason)} |`,
    )
    .join('\n');

  const routeRows = brief.routes
    .map((route) => `| \`${route.method}\` | \`${escapeCell(route.path)}\` | \`${route.file}:${route.line}\` |`)
    .join('\n');

  const endpointRows = brief.endpoints
    .map((ep) => `| \`${ep.method}\` | \`${escapeCell(ep.url)}\` | \`${ep.file}:${ep.line}\` |`)
    .join('\n');

  const cycleRows = brief.cycleBreaks
    .map(
      (rec) =>
        `| \`${rec.fromPath}:${rec.line}\` → \`${rec.toPath}\` | ${rec.cycleDelta} | ${escapeCell(rec.action)} |`,
    )
    .join('\n');

  const ecoSummary =
    brief.ecosystems.length > 0
      ? brief.ecosystems.map((item) => `${item.ecosystem} (${item.count})`).join(' · ')
      : '未检测到声明依赖';

  return [
    `# ${brief.label} — 架构导读说明书`,
    '',
    `> 由码镜 VibeLens 端侧确定性引擎自动生成 · ${brief.totalFiles} 文件 / ${brief.totalLoc} 行 / ${brief.totalEdges} 条依赖 / ${brief.cycles} 组循环依赖`,
    `> 依赖生态：${ecoSummary}`,
    '',
    '## 1. 推荐源码阅读顺序',
    '',
    '| 顺序 | 文件路径 | 角色 | 架构层 | 阅读理由 |',
    '|---|---|---|---|---|',
    readingRows || '| - | 无 | - | - | - |',
    '',
    '## 2. 四层架构分布',
    '',
    '| 架构层 | 文件数 | 代码行数 | 出边数 |',
    '|---|---|---|---|',
    layerRows,
    '',
    '## 3. 服务路由清单',
    '',
    brief.routes.length > 0
      ? ['| 方法 | 路由 | 定义位置 |', '|---|---|---|', routeRows].join('\n')
      : '本次静态扫描未检测到显式 HTTP 路由声明。',
    '',
    '## 4. 外部请求端点',
    '',
    brief.endpoints.length > 0
      ? ['| 方法 | 目标地址 | 调用位置 |', '|---|---|---|', endpointRows].join('\n')
      : '本次静态扫描未检测到显式 HTTP 出站端点。',
    '',
    '## 5. 循环依赖与解耦指引',
    '',
    brief.cycleBreaks.length > 0
      ? ['| 优先断开边 | 环分量变化 | 解耦动作 |', '|---|---|---|', cycleRows].join('\n')
      : '当前架构无强连通循环依赖。',
    '',
  ].join('\n');
}
