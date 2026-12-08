import type {
  ArchitectureGraph,
  BlastRadius,
  Finding,
  FrozenFile,
  LayerId,
  SourceFile,
  SurgicalTarget,
} from '../types';
import { LAYER_LABEL } from '../types';
import { clamp } from '../utils/hash';
import { isConfigPath, isEntryPath } from '../utils/path';

const MAX_REVERSE_DEPTH = 8;
const MAX_FORWARD_DEPTH = 3;

function fileId(path: string): string {
  return `file:${path}`;
}

function pathOfNodeId(id: string): string | null {
  return id.startsWith('file:') ? id.slice(5) : null;
}

function sortedPush(map: Map<string, string[]>, key: string, value: string): void {
  const list = map.get(key);
  if (!list) {
    map.set(key, [value]);
    return;
  }
  if (!list.includes(value)) list.push(value);
}

function buildAdjacency(graph: ArchitectureGraph): { forward: Map<string, string[]>; reverse: Map<string, string[]> } {
  const forward = new Map<string, string[]>();
  const reverse = new Map<string, string[]>();
  for (const node of graph.nodes) {
    if (node.kind === 'file') {
      forward.set(node.path, []);
      reverse.set(node.path, []);
    }
  }
  for (const edge of graph.edges) {
    const from = pathOfNodeId(edge.from);
    const to = pathOfNodeId(edge.to);
    if (!from || !to) continue;
    sortedPush(forward, from, to);
    sortedPush(reverse, to, from);
  }
  for (const list of forward.values()) list.sort();
  for (const list of reverse.values()) list.sort();
  return { forward, reverse };
}

function bfs(start: string, adjacency: Map<string, string[]>, maxDepth: number): Map<string, number> {
  const depths = new Map<string, number>([[start, 0]]);
  const queue: string[] = [start];
  let cursor = 0;
  while (cursor < queue.length) {
    const current = queue[cursor];
    cursor += 1;
    const depth = depths.get(current) ?? 0;
    if (depth >= maxDepth) continue;
    for (const next of adjacency.get(current) ?? []) {
      if (depths.has(next)) continue;
      depths.set(next, depth + 1);
      queue.push(next);
    }
  }
  return depths;
}

function mergeReason(existing: string, next: string): string {
  if (existing.includes(next)) return existing;
  return `${existing} · ${next}`;
}

function mergeTargets(map: Map<string, SurgicalTarget>, path: string, reason: string, findingId: string): void {
  const existing = map.get(path);
  if (!existing) {
    map.set(path, { path, reason, findingIds: findingId ? [findingId] : [] });
    return;
  }
  existing.reason = mergeReason(existing.reason, reason);
  if (findingId && !existing.findingIds.includes(findingId)) existing.findingIds.push(findingId);
}

export function computeBlastRadius(
  graph: ArchitectureGraph,
  files: SourceFile[],
  targetPath: string,
  finding: Finding | null,
): BlastRadius {
  const { forward, reverse } = buildAdjacency(graph);
  const nodeByPath = new Map(graph.nodes.filter((node) => node.kind === 'file').map((node) => [node.path, node]));
  const fileByPath = new Map(files.map((file) => [file.path, file]));
  const targetNode = nodeByPath.get(targetPath);

  const reverseDepths = bfs(targetPath, reverse, MAX_REVERSE_DEPTH);
  const forwardDepths = bfs(targetPath, forward, MAX_FORWARD_DEPTH);
  reverseDepths.delete(targetPath);
  forwardDepths.delete(targetPath);

  const directImporters = [...reverseDepths.entries()]
    .filter(([, depth]) => depth === 1)
    .map(([path]) => path)
    .sort();
  const transitiveImporters = [...reverseDepths.entries()]
    .filter(([, depth]) => depth > 1)
    .map(([path]) => path)
    .sort();
  const directDeps = [...forwardDepths.entries()]
    .filter(([, depth]) => depth === 1)
    .map(([path]) => path)
    .sort();
  const transitiveDeps = [...forwardDepths.entries()]
    .filter(([, depth]) => depth > 1)
    .map(([path]) => path)
    .sort();

  const surgical = new Map<string, SurgicalTarget>();
  mergeTargets(surgical, targetPath, '缺陷定位文件', finding?.id ?? '');

  const sharedLiteralFiles: string[] = [];
  const literal = finding?.scope.literal;
  if (literal && literal.length >= 12) {
    for (const file of files) {
      if (file.path === targetPath) continue;
      if (!file.content.includes(literal)) continue;
      sharedLiteralFiles.push(file.path);
      mergeTargets(surgical, file.path, '同源字面量副本', finding?.id ?? '');
    }
    sharedLiteralFiles.sort();
  }

  if (finding?.scope.kind === 'symbol' && finding.scope.symbols && finding.scope.symbols.length > 0) {
    const symbols = new Set(finding.scope.symbols);
    for (const edge of graph.edges) {
      if (edge.to !== fileId(targetPath)) continue;
      const importer = pathOfNodeId(edge.from);
      if (!importer || !directImporters.includes(importer)) continue;
      if (!edge.symbols.some((symbol) => symbols.has(symbol))) continue;
      mergeTargets(surgical, importer, '导出符号契约同步', finding.id);
    }
  }

  if (finding?.scope.relatedFiles) {
    for (const related of finding.scope.relatedFiles) {
      if (!fileByPath.has(related)) continue;
      mergeTargets(surgical, related, '关联配置同步', finding.id);
    }
  }

  const frozenCandidates = new Map<string, FrozenFile>();
  const addFrozen = (path: string, reason: string, depth: number): void => {
    if (path === targetPath || surgical.has(path) || !fileByPath.has(path)) return;
    if (frozenCandidates.has(path)) return;
    frozenCandidates.set(path, { path, reason, depth });
  };

  for (const path of graph.entryPaths) {
    if (isEntryPath(path)) addFrozen(path, '应用入口：禁止改动', 0);
  }
  for (const path of graph.nodes.filter((node) => node.kind === 'file').map((node) => node.path)) {
    if (isConfigPath(path)) addFrozen(path, '构建 / 打包配置：禁止改动', 0);
  }
  for (const [path, depth] of reverseDepths) {
    addFrozen(path, depth === 1 ? '直接下游：改动会改变其运行时契约' : '传递下游：回归风险沿依赖链传播', depth);
  }
  for (const [path, depth] of forwardDepths) {
    addFrozen(path, depth === 1 ? '直接上游依赖：只读上下文' : '传递上游依赖：只读上下文', depth);
  }

  const surgicalTargets = [...surgical.values()].sort((a, b) => a.path.localeCompare(b.path));
  const frozenWhitelist = [...frozenCandidates.values()]
    .filter((item) => !surgical.has(item.path))
    .sort((a, b) => a.depth - b.depth || a.path.localeCompare(b.path));

  const affectedPaths = new Set<string>();
  for (const path of reverseDepths.keys()) affectedPaths.add(path);
  for (const path of forwardDepths.keys()) affectedPaths.add(path);
  for (const path of sharedLiteralFiles) affectedPaths.add(path);
  affectedPaths.delete(targetPath);

  const scopePaths = new Set<string>([targetPath, ...affectedPaths, ...surgicalTargets.map((item) => item.path)]);
  let affectedLoc = 0;
  for (const path of scopePaths) {
    affectedLoc += nodeByPath.get(path)?.loc ?? fileByPath.get(path)?.content.split('\n').length ?? 0;
  }

  let crossLayerEdges = 0;
  const externalPackages = new Set<string>();
  let fanIn = 0;
  let fanOut = 0;
  for (const edge of graph.edges) {
    const from = pathOfNodeId(edge.from);
    const to = pathOfNodeId(edge.to);
    const toPackage = edge.to.startsWith('pkg:');
    if (from === targetPath && to) fanOut += 1;
    if (to === targetPath && from) fanIn += 1;
    if (from && to && scopePaths.has(from) && scopePaths.has(to)) {
      const fromLayer: LayerId | undefined = nodeByPath.get(from)?.layer;
      const toLayer: LayerId | undefined = nodeByPath.get(to)?.layer;
      if (fromLayer && toLayer && fromLayer !== toLayer) crossLayerEdges += 1;
    }
    if (from && toPackage && scopePaths.has(from)) externalPackages.add(edge.to);
  }

  const cycleMembers = new Set<string>();
  for (const cycle of graph.cycles) {
    for (const path of cycle) {
      if (scopePaths.has(path)) cycleMembers.add(path);
    }
  }

  const metrics = {
    affectedFiles: affectedPaths.size,
    affectedLoc,
    crossLayerEdges,
    externalContracts: externalPackages.size,
    cycleMembers: cycleMembers.size,
    fanIn,
    fanOut,
  };

  const score = clamp(
    Math.min(30, metrics.affectedFiles * 3) +
      Math.min(25, Math.floor(metrics.affectedLoc / 200)) +
      Math.min(20, metrics.crossLayerEdges * 4) +
      Math.min(15, Math.max(0, metrics.fanIn - 1) * 3) +
      (metrics.cycleMembers > 0 ? 10 : 0),
    0,
    100,
  );

  const frozenLayers = new Set<LayerId>();
  for (const item of frozenWhitelist) {
    const layer = nodeByPath.get(item.path)?.layer;
    if (layer) frozenLayers.add(layer);
  }

  const narrative: string[] = [
    `${targetPath} 位于${targetNode ? LAYER_LABEL[targetNode.layer] : '未知层'}；直接下游 ${directImporters.length} 个文件，传递下游 ${transitiveImporters.length} 个文件。`,
    `手术靶点 ${surgicalTargets.length} 个；冻结白名单 ${frozenWhitelist.length} 个文件，覆盖 ${frozenLayers.size} 个图层。`,
    `影响面 ${metrics.affectedFiles} 个文件 / ${metrics.affectedLoc} 行；跨层边 ${metrics.crossLayerEdges} 条，外部契约 ${metrics.externalContracts} 个。`,
  ];
  if (metrics.cycleMembers > 0) {
    narrative.push(`影响集合中有 ${metrics.cycleMembers} 个文件处于依赖环，符号改动会沿环回灌，必须先固定契约再改实现。`);
  }
  if (sharedLiteralFiles.length > 0) {
    narrative.push(`同源字面量在 ${sharedLiteralFiles.length} 个其他文件中出现，必须同步清除，否则修复无效。`);
  }
  if (metrics.fanIn > 3) {
    narrative.push(`靶点直接入度 ${metrics.fanIn}，属于高扇入节点，任何签名变化都会放大回归面。`);
  }

  return {
    targetPath,
    targetKind: 'file',
    directImporters,
    transitiveImporters,
    directDeps,
    transitiveDeps,
    sharedLiteralFiles,
    surgicalTargets,
    frozenWhitelist,
    metrics,
    score: Math.round(score),
    narrative,
  };
}

/** 外部包级冲击波：点击风险包节点时，高亮所有 import 该包的文件。 */
export function computePackageBlastRadius(
  graph: ArchitectureGraph,
  files: SourceFile[],
  packageName: string,
  mode: 'upgrade' | 'remove',
  finding: Finding | null,
): BlastRadius {
  const packageNode = graph.nodes.find((node) => node.kind === 'package' && node.path === packageName);
  const packageId = `pkg:${packageName}`;
  const fileByPath = new Map(files.map((file) => [file.path, file]));
  const nodeByPath = new Map(graph.nodes.filter((node) => node.kind === 'file').map((node) => [node.path, node]));
  const { reverse } = buildAdjacency(graph);
  const directImporters = [...new Set(
    graph.edges
      .filter((edge) => edge.to === packageId)
      .map((edge) => pathOfNodeId(edge.from))
      .filter((path): path is string => path !== null && fileByPath.has(path)),
  )].sort();

  const dependentDepths = new Map<string, number>();
  for (const importer of directImporters) {
    for (const [path, depth] of bfs(importer, reverse, MAX_REVERSE_DEPTH)) {
      if (depth === 0) continue;
      const current = dependentDepths.get(path);
      if (current === undefined || depth < current) dependentDepths.set(path, depth);
    }
  }
  const transitiveImporters = [...dependentDepths.keys()]
    .filter((path) => !directImporters.includes(path))
    .sort();

  const manifestPath = packageNode?.packageInfo?.manifestPath;
  const surgical = new Map<string, SurgicalTarget>();
  const findingId = finding?.id ?? '';
  if (manifestPath && fileByPath.has(manifestPath)) {
    mergeTargets(
      surgical,
      manifestPath,
      mode === 'remove' ? '依赖清单：移除该包' : '依赖清单：锁定安全版本',
      findingId,
    );
  }
  if (mode === 'remove') {
    for (const importer of directImporters) {
      mergeTargets(surgical, importer, '移除对问题包的 import 与调用', findingId);
    }
  }

  const frozen = new Map<string, FrozenFile>();
  const addFrozen = (path: string, reason: string, depth: number): void => {
    if (surgical.has(path) || !fileByPath.has(path) || path === manifestPath) return;
    if (frozen.has(path)) return;
    frozen.set(path, { path, reason, depth });
  };
  if (mode === 'upgrade') {
    for (const importer of directImporters) {
      addFrozen(importer, '直接引用该包：升级期间源码只读', 1);
    }
  } else {
    for (const importer of directImporters) {
      if (surgical.has(importer)) continue;
      addFrozen(importer, '直接引用该包：随移除动作同步只读', 1);
    }
  }
  for (const path of transitiveImporters) {
    addFrozen(path, '传递下游：受依赖升级 / 移除的回归风险影响', (dependentDepths.get(path) ?? 1) + 1);
  }
  for (const path of graph.entryPaths) {
    if (isEntryPath(path)) addFrozen(path, '应用入口：禁止改动', 0);
  }
  for (const node of graph.nodes) {
    if (node.kind === 'file' && isConfigPath(node.path) && node.path !== manifestPath) {
      addFrozen(node.path, '构建 / 打包配置：禁止改动', 0);
    }
  }

  const affected = new Set<string>([...directImporters, ...transitiveImporters]);
  if (manifestPath) affected.delete(manifestPath);
  const scopePaths = new Set<string>([...affected, ...surgical.keys()]);
  let affectedLoc = 0;
  for (const path of scopePaths) {
    affectedLoc += nodeByPath.get(path)?.loc ?? fileByPath.get(path)?.content.split('\n').length ?? 0;
  }
  let crossLayerEdges = 0;
  let fanIn = 0;
  for (const edge of graph.edges) {
    if (edge.to === packageId) fanIn += 1;
    const from = pathOfNodeId(edge.from);
    const to = pathOfNodeId(edge.to);
    if (!from || !to || !scopePaths.has(from) || !scopePaths.has(to)) continue;
    const fromLayer = nodeByPath.get(from)?.layer;
    const toLayer = nodeByPath.get(to)?.layer;
    if (fromLayer && toLayer && fromLayer !== toLayer) crossLayerEdges += 1;
  }
  const cycleMembers = graph.cycleMembers.filter((path) => scopePaths.has(path)).length;
  const metrics = {
    affectedFiles: affected.size,
    affectedLoc,
    crossLayerEdges,
    externalContracts: packageNode ? 1 : 0,
    cycleMembers,
    fanIn,
    fanOut: 0,
  };
  const score = Math.round(
    clamp(
      Math.min(30, metrics.affectedFiles * 3) +
        Math.min(25, Math.floor(metrics.affectedLoc / 200)) +
        Math.min(20, metrics.crossLayerEdges * 4) +
        Math.min(15, Math.max(0, metrics.fanIn - 1) * 3) +
        (metrics.cycleMembers > 0 ? 10 : 0),
      0,
      100,
    ),
  );
  const ecosystem = packageNode?.packageInfo?.ecosystem ?? 'npm';
  const narrative = [
    `外部包 ${packageName}@${packageNode?.packageInfo?.requestedVersion ?? 'unknown'} 被 ${directImporters.length} 个文件直接 import。`,
    `影响面 ${metrics.affectedFiles} 个文件 / ${metrics.affectedLoc} 行；手术靶点 ${surgical.size} 个，冻结 ${frozen.size} 个文件。`,
    mode === 'remove'
      ? '修复模式为移除：依赖清单与直接 import 文件属于手术靶点，其余下游冻结。'
      : '修复模式为升级：只允许改依赖清单，所有 import 该包的源码冻结。',
  ];
  if (cycleMembers > 0) narrative.push(`影响集合中有 ${cycleMembers} 个文件处于依赖环，升级后必须回归验证。`);

  return {
    targetPath: packageName,
    targetKind: 'package',
    packageName,
    ecosystem,
    directImporters,
    transitiveImporters,
    directDeps: [],
    transitiveDeps: [],
    sharedLiteralFiles: [],
    surgicalTargets: [...surgical.values()].sort((a, b) => a.path.localeCompare(b.path)),
    frozenWhitelist: [...frozen.values()].sort((a, b) => a.depth - b.depth || a.path.localeCompare(b.path)),
    metrics,
    score,
    narrative,
  };
}

export interface AggregateBlast {
  targets: SurgicalTarget[];
  frozen: FrozenFile[];
  targetPaths: string[];
  blasts: BlastRadius[];
  maxScore: number;
}

/** 多缺陷契约范围：靶点取并集，冻结项剔除任何手术靶点。 */
export function aggregateBlastRadius(
  findings: Finding[],
  graph: ArchitectureGraph,
  files: SourceFile[],
): AggregateBlast {
  const targets = new Map<string, SurgicalTarget>();
  const frozen = new Map<string, FrozenFile>();
  const blasts: BlastRadius[] = [];

  for (const finding of findings) {
    const blast =
      finding.scope.kind === 'package' && finding.scope.packageName
        ? computePackageBlastRadius(
            graph,
            files,
            finding.scope.packageName,
            finding.scope.packageFix ?? 'upgrade',
            finding,
          )
        : computeBlastRadius(graph, files, finding.file, finding);
    blasts.push(blast);
    for (const target of blast.surgicalTargets) {
      const existing = targets.get(target.path);
      if (!existing) {
        targets.set(target.path, { ...target, findingIds: [...target.findingIds] });
      } else {
        existing.reason = mergeReason(existing.reason, target.reason);
        for (const id of target.findingIds) {
          if (!existing.findingIds.includes(id)) existing.findingIds.push(id);
        }
      }
    }
    for (const item of blast.frozenWhitelist) {
      const existing = frozen.get(item.path);
      if (!existing) {
        frozen.set(item.path, { ...item });
      } else if (item.depth < existing.depth) {
        frozen.set(item.path, { ...item });
      }
    }
  }

  const targetPaths = [...targets.keys()].sort();
  const targetSet = new Set(targetPaths);
  const frozenList = [...frozen.values()]
    .filter((item) => !targetSet.has(item.path))
    .sort((a, b) => a.depth - b.depth || a.path.localeCompare(b.path));

  return {
    targets: [...targets.values()].sort((a, b) => a.path.localeCompare(b.path)),
    frozen: frozenList,
    targetPaths,
    blasts,
    maxScore: blasts.reduce((max, blast) => Math.max(max, blast.score), 0),
  };
}
