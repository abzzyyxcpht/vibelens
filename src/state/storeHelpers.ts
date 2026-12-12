import { runAudit } from '../core/audit/engine';
import { resolvePresetRuleIds } from '../core/audit/presets';
import { ensureRulesRegistered } from '../core/audit/rules';
import { computeBlastRadius, computePackageBlastRadius } from '../core/graph/blastRadius';
import { computeHealthSnapshot } from '../core/health/metrics';
import { collectParseCoverage } from '../core/health/parseCoverage';
import { ruleRegistry } from '../core/registry';
import type {
  ArchitectureGraph,
  AuditResult,
  BlastRadius,
  CompiledContract,
  Finding,
  ParsedFile,
  RepairSession,
  RulePresetId,
  Severity,
  SourceDescriptor,
  SourceFile,
} from '../core/types';
import type { AppData, ContractView } from './storeTypes';

const SEVERITY_RANK: Record<Severity, number> = { blocker: 0, warning: 1, missing: 2 };

/** 显式排序：严重度 → 文件 → 行号 → 规则 ID，保证同一输入逐字节同一输出。 */
export function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort(
    (a, b) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
      a.file.localeCompare(b.file) ||
      a.line - b.line ||
      a.ruleId.localeCompare(b.ruleId),
  );
}

/** 合并三类来源的发现并排序。 */
export function mergeFindings(staticFindings: Finding[], supplyFindings: Finding[], semanticFindings: Finding[]): Finding[] {
  return sortFindings([...staticFindings, ...supplyFindings, ...semanticFindings]);
}

/** 只保留仍然存在于新发现列表中的勾选项。 */
export function keepChecked(checkedIds: string[], findings: Finding[]): string[] {
  const ids = new Set(findings.map((finding) => finding.id));
  return checkedIds.filter((id) => ids.has(id));
}

export function blastForFinding(graph: ArchitectureGraph, files: SourceFile[], finding: Finding): BlastRadius {
  if (finding.scope.kind === 'package' && finding.scope.packageName) {
    return computePackageBlastRadius(
      graph,
      files,
      finding.scope.packageName,
      finding.scope.packageFix ?? 'upgrade',
      finding,
    );
  }
  return computeBlastRadius(graph, files, finding.file, finding);
}

/** 按规则集重跑静态规则；规则注册在首次调用时完成。 */
export function runPresetAudit(files: SourceFile[], parsed: ParsedFile[], preset: RulePresetId): AuditResult {
  ensureRulesRegistered();
  return runAudit(files, parsed, { ruleIds: resolvePresetRuleIds(preset, ruleRegistry.list()) });
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '未知错误';
}

export function contractFromRepair(session: RepairSession): ContractView {
  return {
    targetId: session.contract.targetId,
    label: session.contract.label,
    contractId: session.contract.contractId,
    specPath: session.contract.specPath,
    rulesPath: session.contract.rulesPath,
    skillPath: session.contract.skillPath,
    artifacts: session.contract.artifacts,
    summary: session.contract.summary,
    generatedAt: session.generatedAt,
  };
}

/** 记录某个文件集合编译出的契约，用于判断复检是否针对同一批源码。 */
export const compiledFrom = new WeakMap<SourceFile[], CompiledContract>();

export function withoutRawSecret(finding: Finding): Finding {
  const scope = { ...finding.scope };
  delete scope.literal;
  return { ...finding, scope };
}

/** 从当前状态构造健康快照输入；projectId 缺省时沿用 source 上的标识。 */
export function healthSnapshotFor(state: AppData, projectId = state.source?.projectId) {
  return computeHealthSnapshot({
    label: state.source?.label ?? '未命名项目',
    files: state.files,
    graph: state.graph,
    findings: state.findings,
    parseCoverage: collectParseCoverage(state.files, state.parsed),
    dependencies: state.dependencies,
    supplyDegraded: state.supplyStatus === 'offline',
    preset: state.rulePreset,
    projectId,
    historyAliases: state.source?.historyAliases,
  });
}

/** 判断新接入的来源是否与上一次是同一个项目，用于保留修复会话。 */
export function isSameSource(previous: SourceDescriptor | null, next: SourceDescriptor): boolean {
  if (!previous) return false;
  if (next.projectId) return previous.projectId === next.projectId;
  if (next.sampleId) return previous.sampleId === next.sampleId;
  return previous.kind === next.kind && previous.label === next.label;
}
