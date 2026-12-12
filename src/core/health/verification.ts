import type { Finding, RepairVerification, RepairVerificationStatus, SourceFile } from '../types';
import { fnv1a } from '../utils/hash';

export type EvidenceState = 'not-required' | 'pending' | 'ready' | 'degraded' | 'done';

export interface FrozenBaseline {
  path: string;
  hash: string;
}

export interface RepairVerificationInput {
  baselineFindings: Finding[];
  baselineProjectFindingIds?: string[];
  baselineFindingCount?: number;
  baselinePaths?: string[];
  currentFindings: Finding[];
  /** Files with failed or recovered parses in the current scan. Legacy callers may omit this. */
  incompleteParsePaths?: readonly string[];
  baselineFiles: SourceFile[];
  currentFiles: SourceFile[];
  frozen: FrozenBaseline[];
  baselinePreset: string;
  currentPreset: string;
  baselineReadiness: number;
  currentReadiness: number;
  supplyEvidence: EvidenceState;
  semanticEvidence: EvidenceState;
}

export function stableFindingFingerprint(finding: Finding): string {
  const scope = [
    finding.scope.kind,
    finding.scope.packageName ?? '',
    ...(finding.scope.symbols ?? []),
  ].join(':');
  const evidence = `${finding.title}\n${finding.excerpt}`.replace(/\s+/g, ' ').trim();
  return fnv1a([finding.ruleId, finding.file, finding.origin, scope, evidence].join('|'));
}

function isUnresolvedEvidence(state: EvidenceState): boolean {
  return state === 'pending' || state === 'degraded';
}

/** 保守比较修复前后证据；缺少扫描证据时不把条目的缺席当作成功。 */
export function verifyRepair(input: RepairVerificationInput): RepairVerification {
  const incompletePaths = new Set(input.incompleteParsePaths);
  const existingIds = new Set(input.baselineProjectFindingIds);
  const selectedIds = new Set(input.baselineFindings.map(finding => finding.id));
  const candidatesToTrack = input.currentFindings.filter(finding => !existingIds.has(finding.id) || selectedIds.has(finding.id));
  const currentById = new Map(candidatesToTrack.map((finding) => [finding.id, finding]));
  const unused = new Set(currentById.keys());
  const currentFingerprints = new Map<string, Finding[]>();
  const baselineFingerprintCounts = new Map<string, number>();
  for (const finding of candidatesToTrack) {
    const fingerprint = stableFindingFingerprint(finding);
    currentFingerprints.set(fingerprint, [...(currentFingerprints.get(fingerprint) ?? []), finding]);
  }
  for (const finding of input.baselineFindings) {
    const fingerprint = stableFindingFingerprint(finding);
    baselineFingerprintCounts.set(fingerprint, (baselineFingerprintCounts.get(fingerprint) ?? 0) + 1);
  }

  const resolvedIds: string[] = [];
  const pendingEvidenceIds: string[] = [];
  const remainingIds: string[] = [];
  const ambiguousIds: string[] = [];
  const moved: { beforeId: string; afterId: string }[] = [];

  for (const baseline of input.baselineFindings) {
    const exact = currentById.get(baseline.id);
    if (exact && unused.has(exact.id)) {
      unused.delete(exact.id);
      remainingIds.push(baseline.id);
      continue;
    }

    const fingerprint = stableFindingFingerprint(baseline);
    const candidates = (currentFingerprints.get(fingerprint) ?? []).filter((finding) => unused.has(finding.id));
    const baselineDuplicates = baselineFingerprintCounts.get(fingerprint) ?? 0;
    if (candidates.length === 1 && baselineDuplicates === 1) {
      unused.delete(candidates[0].id);
      moved.push({ beforeId: baseline.id, afterId: candidates[0].id });
      remainingIds.push(baseline.id);
      continue;
    }
    if (candidates.length > 0 || baselineDuplicates > 1) {
      ambiguousIds.push(baseline.id);
      remainingIds.push(baseline.id);
      continue;
    }

    const sameRuleAndFile = input.currentFindings.some(
      (finding) => unused.has(finding.id) && finding.ruleId === baseline.ruleId && finding.file === baseline.file,
    );
    if (sameRuleAndFile) remainingIds.push(baseline.id);
    else if ((baseline.origin === 'supply' && isUnresolvedEvidence(input.supplyEvidence)) ||
      (baseline.origin === 'semantic' && isUnresolvedEvidence(input.semanticEvidence)) ||
      (baseline.origin === 'static' && (input.currentPreset !== input.baselinePreset || incompletePaths.has(baseline.file)))) {
      pendingEvidenceIds.push(baseline.id);
    } else resolvedIds.push(baseline.id);
  }

  const missingIdentities = !input.baselineProjectFindingIds && (input.baselineFindingCount ?? 0) > input.baselineFindings.length && unused.size > 0;
  const newFindingIds = missingIdentities ? [] : [...unused].sort();
  const currentByPath = new Map(input.currentFiles.map((file) => [file.path, file]));
  const frozenChanges: { path: string; reason: string }[] = [];
  for (const item of input.frozen) {
    const current = currentByPath.get(item.path);
    if (!current) frozenChanges.push({ path: item.path, reason: '文件已缺失' });
    else if (fnv1a(current.content) !== item.hash) frozenChanges.push({ path: item.path, reason: '内容已变化' });
  }
  if (input.baselinePaths) {
    const baselinePaths = new Set(input.baselinePaths);
    for (const path of currentByPath.keys()) {
      if (!baselinePaths.has(path)) frozenChanges.push({ path, reason: '新增文件超出契约白名单' });
    }
  }

  const reasons: string[] = [];
  let inconclusive = missingIdentities;
  if (missingIdentities) reasons.push('旧快照缺少契约外风险身份，无法确认新增项');
  if (incompletePaths.size > 0) {
    inconclusive = true;
    const paths = [...incompletePaths].sort();
    const sample = paths.slice(0, 3).join('、') + (paths.length > 3 ? ' 等' : '');
    reasons.push(`本次扫描有 ${paths.length} 个文件未完整解析（${sample}），请排除解析告警后复扫，以核对风险变化`);
  }
  if (input.baselinePreset !== input.currentPreset) {
    inconclusive = true;
    reasons.push(`规则集已从 ${input.baselinePreset} 变为 ${input.currentPreset}，需要按原规则集复扫`);
  }
  if (isUnresolvedEvidence(input.supplyEvidence)) {
    inconclusive = true;
    reasons.push(input.supplyEvidence === 'pending' ? '供应链仍在核验，暂不能判定相关风险已消除' : '供应链证据离线或降级，暂不能判定相关风险已消除');
  }
  if (isUnresolvedEvidence(input.semanticEvidence)) {
    inconclusive = true;
    reasons.push(input.semanticEvidence === 'pending' ? '语义复扫尚未完成' : '语义证据不可用，需要恢复同类语义复扫');
  }
  if (resolvedIds.length > 0) reasons.push(`${resolvedIds.length} 条基线风险在当前结果中消失`);
  if (moved.length > 0) reasons.push(`${moved.length} 条风险仅位置移动，仍需修复`);
  if (ambiguousIds.length > 0) reasons.push(`${ambiguousIds.length} 条风险指纹存在歧义，需人工确认`);
  if (remainingIds.length > moved.length + ambiguousIds.length) reasons.push('仍有基线风险存在');
  if (newFindingIds.length > 0) reasons.push(`发现 ${newFindingIds.length} 条新增或证据已变化的风险`);
  if (frozenChanges.length > 0) reasons.push(`${frozenChanges.length} 个白名单外文件发生变化`);
  if (input.currentReadiness < input.baselineReadiness) reasons.push('就绪分低于修复前基线');

  const failed =
    remainingIds.length > 0 ||
    newFindingIds.length > 0 ||
    frozenChanges.length > 0 ||
    input.currentReadiness < input.baselineReadiness;
  const status: RepairVerificationStatus = failed ? 'fail' : inconclusive ? 'inconclusive' : 'pass';
  if (status === 'pass') reasons.push('静态复检通过（已执行范围）；构建与运行时仍需外部验证');
  else if (status === 'inconclusive' && reasons.length === 0) reasons.push('当前证据不足，无法判定');

  return {
    status,
    resolvedIds: resolvedIds.sort(),
    pendingEvidenceIds: pendingEvidenceIds.sort(),
    remainingIds: remainingIds.sort(),
    ambiguousIds: ambiguousIds.sort(),
    moved: moved.sort((a, b) => a.beforeId.localeCompare(b.beforeId)),
    newFindingIds,
    frozenChanges,
    reasons,
  };
}
