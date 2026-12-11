/**
 * 风险根因聚类：把同一根因引发的多个 Finding 聚合成 RiskCluster。
 *
 * 设计约束：
 * - 纯函数：只读取入参，不修改 findings / graph / files；
 * - 确定性：不依赖随机数、时间、网络或模型，输入顺序打乱后结果一致；
 * - 一条 Finding 允许同时出现在多个簇中（例如既属于同文件簇，又属于同规则簇）。
 *
 * 聚类维度：
 * - file  ：同一文件内 >= 2 条风险；
 * - rule   ：同一 ruleId 前缀（首个 '-' 之前，如 XSS）内 >= 2 条风险；
 * - cycle  ：同一强连通分量（graph.cycles 的真实 SCC 数据）内的风险 >= 2 条；
 * - impact：两条风险的 Blast Radius 受影响文件集合 Jaccard >= 0.5 时合并。
 */
import { SEVERITY_ORDER } from '../types';
import type { ArchitectureGraph, BlastRadius, Finding, Severity, SourceFile } from '../types';
import { stableId } from '../utils/hash';
import { blastForFinding } from './priority';

export type RiskClusterKind = 'file' | 'rule' | 'cycle' | 'impact';

export interface RiskCluster {
  /** 稳定 ID：由 kind 与根因键哈希得到，同输入必得同 ID。 */
  id: string;
  kind: RiskClusterKind;
  title: string;
  reason: string;
  /** 簇内 Finding ID，去重并升序，保证与输入顺序无关。 */
  findingIds: string[];
  /** 簇内最高严重度。 */
  severity: Severity;
  /** 根因文件；无法定位时省略。 */
  rootFile?: string;
}

/** impact 簇的合并阈值：受影响文件集合的 Jaccard 相似度下限。 */
const IMPACT_JACCARD_THRESHOLD = 0.5;

/** 尚未渲染的簇：持有成员 Finding 与根因键，渲染时再生成标题与说明。 */
interface ClusterGroup {
  kind: RiskClusterKind;
  /** 根因键：同 kind 下 causeKey 相同即视为同一根因，只保留一个簇。 */
  causeKey: string;
  findings: Finding[];
  /** cycle 簇的 SCC 文件列表（已排序）；其他簇为空数组。 */
  cyclePaths: string[];
}

/** 码点序比较：比 localeCompare 更稳定，不受运行环境语言影响。 */
function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function compareFinding(left: Finding, right: Finding): number {
  return (
    compareText(left.id, right.id) ||
    compareText(left.file, right.file) ||
    left.line - right.line ||
    compareText(left.ruleId, right.ruleId)
  );
}

function severityRank(severity: Severity): number {
  const rank = SEVERITY_ORDER.indexOf(severity);
  return rank < 0 ? SEVERITY_ORDER.length : rank;
}

/** 取簇内最高严重度：blocker > warning > missing（以 SEVERITY_ORDER 为准）。 */
function maxSeverity(findings: Finding[]): Severity {
  return findings.reduce<Severity>(
    (worst, finding) => (severityRank(finding.severity) < severityRank(worst) ? finding.severity : worst),
    findings[0]?.severity ?? 'missing',
  );
}

/** 规则前缀：首个 '-' 之前的部分，如 XSS-005 → XSS；没有 '-' 时整段即前缀。 */
function rulePrefixOf(ruleId: string): string {
  const index = ruleId.indexOf('-');
  return index > 0 ? ruleId.slice(0, index) : ruleId;
}

function pushGroup(map: Map<string, Finding[]>, key: string, finding: Finding): void {
  const list = map.get(key);
  if (list) list.push(finding);
  else map.set(key, [finding]);
}

/** 与 computeBlastRadius 的 metrics.affectedFiles 保持一致：下游 + 上游 + 同源字面量副本。 */
function affectedFilesOf(blast: BlastRadius): Set<string> {
  return new Set<string>([
    ...blast.directImporters,
    ...blast.transitiveImporters,
    ...blast.directDeps,
    ...blast.transitiveDeps,
    ...blast.sharedLiteralFiles,
  ]);
}

/** Jaccard 相似度；任一集合为空时无法定义，返回 null 由调用方跳过。 */
function jaccard(left: Set<string>, right: Set<string>): number | null {
  if (left.size === 0 || right.size === 0) return null;
  let intersection = 0;
  for (const path of left) {
    if (right.has(path)) intersection += 1;
  }
  const union = left.size + right.size - intersection;
  return union === 0 ? null : intersection / union;
}

/** 逐条计算影响面；计算失败或集合为空时不下结论，直接不参与 impact 聚类。 */
function collectAffected(
  findings: Finding[],
  graph: ArchitectureGraph,
  files: SourceFile[],
): Map<Finding, Set<string>> {
  const affected = new Map<Finding, Set<string>>();
  for (const finding of findings) {
    try {
      const blast = blastForFinding(finding, graph, files);
      const paths = affectedFilesOf(blast);
      if (paths.size > 0) affected.set(finding, paths);
    } catch {
      // 影响面无法计算：跳过该条，不臆造集合。
    }
  }
  return affected;
}

/** 用并查集把 Jaccard >= 阈值的风险对连通成 impact 簇。 */
function impactGroups(ordered: Finding[], affected: Map<Finding, Set<string>>): ClusterGroup[] {
  const parent = ordered.map((_, index) => index);

  const find = (index: number): number => {
    let current = index;
    while (parent[current] !== current) {
      parent[current] = parent[parent[current]];
      current = parent[current];
    }
    return current;
  };

  const union = (left: number, right: number): void => {
    const leftRoot = find(left);
    const rightRoot = find(right);
    if (leftRoot === rightRoot) return;
    // 固定把较大根挂到较小根下，保证连通分量表示与配对顺序无关。
    if (leftRoot < rightRoot) parent[rightRoot] = leftRoot;
    else parent[leftRoot] = rightRoot;
  };

  for (let i = 0; i < ordered.length; i += 1) {
    const left = affected.get(ordered[i]);
    if (!left) continue;
    for (let j = i + 1; j < ordered.length; j += 1) {
      const right = affected.get(ordered[j]);
      if (!right) continue;
      const similarity = jaccard(left, right);
      if (similarity !== null && similarity >= IMPACT_JACCARD_THRESHOLD) union(i, j);
    }
  }

  const membersByRoot = new Map<number, Finding[]>();
  for (let index = 0; index < ordered.length; index += 1) {
    const root = find(index);
    const list = membersByRoot.get(root);
    if (list) list.push(ordered[index]);
    else membersByRoot.set(root, [ordered[index]]);
  }

  const groups: ClusterGroup[] = [];
  for (const members of membersByRoot.values()) {
    if (members.length < 2) continue;
    const unionPaths = new Set<string>();
    for (const member of members) {
      for (const path of affected.get(member) ?? []) unionPaths.add(path);
    }
    groups.push({
      kind: 'impact',
      causeKey: [...unionPaths].sort(compareText).join('\u0000'),
      findings: members,
      cyclePaths: [],
    });
  }
  return groups;
}

/** 同 kind + 同根因键的簇只保留一个：合并成员，避免重复根因。 */
function mergeGroups(groups: ClusterGroup[]): ClusterGroup[] {
  const merged = new Map<string, ClusterGroup>();
  for (const group of groups) {
    const key = `${group.kind}\u0000${group.causeKey}`;
    const existing = merged.get(key);
    if (!existing) {
      merged.set(key, { ...group, findings: [...group.findings], cyclePaths: [...group.cyclePaths] });
      continue;
    }
    for (const finding of group.findings) {
      if (!existing.findings.includes(finding)) existing.findings.push(finding);
    }
    for (const path of group.cyclePaths) {
      if (!existing.cyclePaths.includes(path)) existing.cyclePaths.push(path);
    }
  }
  return [...merged.values()];
}

/** 出现风险最多的文件；并列时取路径字典序最小者。 */
function dominantFile(findings: Finding[]): string | undefined {
  const counts = new Map<string, number>();
  for (const finding of findings) {
    counts.set(finding.file, (counts.get(finding.file) ?? 0) + 1);
  }
  let best: string | undefined;
  for (const [file, count] of counts) {
    if (best === undefined) {
      best = file;
      continue;
    }
    const bestCount = counts.get(best) ?? 0;
    if (count > bestCount || (count === bestCount && compareText(file, best) < 0)) best = file;
  }
  return best;
}

/** impact 簇的锚点：严重度最高 → 影响面最大 → ID 最小。 */
function anchorFinding(findings: Finding[], affected: Map<Finding, Set<string>>): Finding | undefined {
  let anchor: Finding | undefined;
  for (const finding of findings) {
    if (!anchor || isStrongerAnchor(finding, anchor, affected)) anchor = finding;
  }
  return anchor;
}

function isStrongerAnchor(
  candidate: Finding,
  current: Finding,
  affected: Map<Finding, Set<string>>,
): boolean {
  const rank = severityRank(candidate.severity) - severityRank(current.severity);
  if (rank !== 0) return rank < 0;
  const size = (affected.get(candidate)?.size ?? 0) - (affected.get(current)?.size ?? 0);
  if (size !== 0) return size > 0;
  return compareText(candidate.id, current.id) < 0;
}

function resolveRootFile(group: ClusterGroup, affected: Map<Finding, Set<string>>): string | undefined {
  if (group.kind === 'file') return group.causeKey;
  if (group.kind === 'impact') return anchorFinding(group.findings, affected)?.file;
  return dominantFile(group.findings);
}

function describeGroup(
  group: ClusterGroup,
  count: number,
  rootFile: string | undefined,
  affected: Map<Finding, Set<string>>,
): { title: string; reason: string } {
  const files = new Set(group.findings.map((finding) => finding.file));
  const rules = [...new Set(group.findings.map((finding) => finding.ruleId))].sort(compareText);

  if (group.kind === 'file') {
    return {
      title: `${rootFile ?? '未知文件'} 内聚集 ${count} 条风险`,
      reason: `同一文件命中 ${rules.length} 条规则（${rules.slice(0, 3).join(' / ')}${rules.length > 3 ? ' 等' : ''}），说明缺陷集中在同一处实现，应按一次根因修复处理。`,
    };
  }
  if (group.kind === 'rule') {
    return {
      title: `规则 ${group.causeKey} 批量命中 ${count} 条风险`,
      reason: `同一规则前缀在 ${files.size} 个文件中重复命中，属于同一类缺陷模式，统一修复比逐个打补丁更可靠。`,
    };
  }
  if (group.kind === 'cycle') {
    return {
      title: `依赖环内聚集 ${count} 条风险`,
      reason: `风险落在同一个强连通分量（${group.cyclePaths.length} 个文件），环内改动会沿依赖回灌，应先固定接口契约再修复。`,
    };
  }
  const unionPaths = new Set<string>();
  for (const finding of group.findings) {
    for (const path of affected.get(finding) ?? []) unionPaths.add(path);
  }
  return {
    title: `影响面重叠的 ${count} 条风险`,
    reason: `这些风险的 Blast Radius 受影响文件以 Jaccard ≥ ${IMPACT_JACCARD_THRESHOLD} 相连（并集 ${unionPaths.size} 个文件），修复任意一处都会波及同一批文件，应合并为一次变更评估。`,
  };
}

function renderGroup(group: ClusterGroup, affected: Map<Finding, Set<string>>): RiskCluster {
  const findingIds = [...new Set(group.findings.map((finding) => finding.id))].sort(compareText);
  const rootFile = resolveRootFile(group, affected);
  const { title, reason } = describeGroup(group, findingIds.length, rootFile, affected);
  const cluster: RiskCluster = {
    id: stableId('cluster', [group.kind, group.causeKey]),
    kind: group.kind,
    title,
    reason,
    findingIds,
    severity: maxSeverity(group.findings),
  };
  if (rootFile) cluster.rootFile = rootFile;
  return cluster;
}

/** 排序：严重度（blocker > warning > missing）→ 簇大小降序 → ID 升序。 */
function compareCluster(left: RiskCluster, right: RiskCluster): number {
  return (
    severityRank(left.severity) - severityRank(right.severity) ||
    right.findingIds.length - left.findingIds.length ||
    compareText(left.id, right.id)
  );
}

/**
 * 把同一根因导致的风险聚合为簇，帮助用户定位真正根因而不是重复处理表面症状。
 *
 * @param findings 审计产出的风险列表（只读，不会被修改）
 * @param graph   架构图（只读；cycle 簇使用 graph.cycles 的 SCC 数据）
 * @param files   源文件（只读；impact 簇计算 Blast Radius 时需要）
 * @returns 按「严重度 → 簇大小 → ID」稳定排序的簇列表
 */
export function correlateFindings(
  findings: Finding[],
  graph: ArchitectureGraph,
  files: SourceFile[],
): RiskCluster[] {
  // 只排序副本，保证不修改入参；规范顺序让输出与输入顺序无关。
  const ordered = [...findings].sort(compareFinding);
  const groups: ClusterGroup[] = [];

  // 1. file：同一文件内 >= 2 条风险
  const byFile = new Map<string, Finding[]>();
  for (const finding of ordered) pushGroup(byFile, finding.file, finding);
  for (const [file, members] of byFile) {
    if (members.length >= 2) {
      groups.push({ kind: 'file', causeKey: file, findings: members, cyclePaths: [] });
    }
  }

  // 2. rule：同一 ruleId 前缀内 >= 2 条风险
  const byRule = new Map<string, Finding[]>();
  for (const finding of ordered) {
    const prefix = rulePrefixOf(finding.ruleId);
    if (prefix) pushGroup(byRule, prefix, finding);
  }
  for (const [prefix, members] of byRule) {
    if (members.length >= 2) {
      groups.push({ kind: 'rule', causeKey: prefix, findings: members, cyclePaths: [] });
    }
  }

  // 3. cycle：同一 SCC 内文件的风险 >= 2 条
  for (const cycle of graph.cycles) {
    const memberPaths = new Set(cycle);
    const members = ordered.filter((finding) => memberPaths.has(finding.file));
    if (members.length < 2) continue;
    const cyclePaths = [...cycle].sort(compareText);
    groups.push({
      kind: 'cycle',
      causeKey: cyclePaths.join('\u0000'),
      findings: members,
      cyclePaths,
    });
  }

  // 4. impact：Blast Radius 受影响文件集合 Jaccard >= 阈值
  const affected = ordered.length >= 2 ? collectAffected(ordered, graph, files) : new Map<Finding, Set<string>>();
  groups.push(...impactGroups(ordered, affected));

  return mergeGroups(groups)
    .map((group) => renderGroup(group, affected))
    .sort(compareCluster);
}
