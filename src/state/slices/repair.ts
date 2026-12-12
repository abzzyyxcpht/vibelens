import { applyValidatedPatches } from '../../core/agent/patchEngine';
import { applyFixPreviews, buildFixPreview } from '../../core/compiler/fixPreview';
import { aggregateBlastRadius, computeBlastRadius } from '../../core/graph/blastRadius';
import { buildArchitectureGraph } from '../../core/graph/buildGraph';
import { projectIdForSource } from '../../core/health/key';
import { clearRepairSession, readRepairSession, writeRepairSession } from '../../core/health/repairStore';
import { parseFilesInWorker } from '../../core/parsers/workerClient';
import { ensureProvidersRegistered } from '../../core/providers/registrySetup';
import { contractTargetRegistry } from '../../core/registry';
import { buildSupplyFindings } from '../../core/supply/findings';
import { cleanVersion, collectDependencies, dependencyKey } from '../../core/supply/manifests';
import type { ContractCompileInput, PackageEvidence, RepairSession, SemanticAuditBundle, SourceFile } from '../../core/types';
import { fnv1a } from '../../core/utils/hash';
import { notify } from '../toast';
import {
  blastForFinding,
  compiledFrom,
  contractFromRepair,
  errorMessage,
  healthSnapshotFor,
  keepChecked,
  mergeFindings,
  runPresetAudit,
  withoutRawSecret,
} from '../storeHelpers';
import type { AppState, RepairActions, SandboxPatchState, StoreGet, StoreSet } from '../storeTypes';

function semanticBundleFor(
  state: AppState,
  generatedAt: string,
  includesSemantic: boolean,
): SemanticAuditBundle | undefined {
  if (state.semanticStatus !== 'done' || !includesSemantic) return undefined;
  return {
    model: state.semanticModel ?? undefined,
    nodeRoles: state.semanticRoles,
    contractHints: state.semanticHints,
    skillMarkdown: state.semanticSkill,
    generatedAt,
  };
}

/** 依赖版本在修补后变更时，剔除旧版本残留证据，避免复检误报旧 CVE。 */
function retainFreshEvidence(
  dependencies: ReturnType<typeof collectDependencies>,
  previousEvidence: Record<string, PackageEvidence>,
): { evidence: Record<string, PackageEvidence>; changed: boolean } {
  const next: Record<string, PackageEvidence> = {};
  let changed = false;
  for (const dependency of dependencies) {
    const key = dependencyKey(dependency.ecosystem, dependency.name);
    const existing = previousEvidence[key];
    if (!existing) {
      changed = true;
      continue;
    }
    const requested = cleanVersion(dependency.version);
    if (existing.requestedVersion && requested && existing.requestedVersion !== requested) {
      changed = true;
      continue;
    }
    next[key] = existing;
  }
  if (Object.keys(next).length !== Object.keys(previousEvidence).length) changed = true;
  return { evidence: next, changed };
}

/** 将新源码集合送回真实的 Worker AST + 建图 + 规则 + 健康复检闭环。 */
async function rescanInMemory(
  nextFiles: SourceFile[],
  sandboxPatch: SandboxPatchState | null,
  note: string,
  set: StoreSet,
  get: StoreGet,
): Promise<boolean> {
  const before = get();
  const project = await parseFilesInWorker(nextFiles);
  if (get().files !== before.files) return false;
  const dependencies = collectDependencies(nextFiles);
  const { graph } = buildArchitectureGraph(nextFiles, project.files, dependencies);
  const audit = runPresetAudit(nextFiles, project.files, before.rulePreset);
  const { evidence, changed: depsChanged } = retainFreshEvidence(dependencies, before.supplyEvidence);
  const supplyFindings = buildSupplyFindings(dependencies, evidence);
  const findings = mergeFindings(audit.findings, supplyFindings, before.semanticFindings);
  const selectedFinding = findings.find((finding) => finding.id === before.selectedFindingId) ?? null;
  const selectedPath =
    before.selectedPath && nextFiles.some((file) => file.path === before.selectedPath) ? before.selectedPath : null;
  const blast = selectedFinding
    ? blastForFinding(graph, nextFiles, selectedFinding)
    : selectedPath
      ? computeBlastRadius(graph, nextFiles, selectedPath, null)
      : null;

  set({
    files: nextFiles,
    parsed: project.files,
    graph,
    dependencies,
    findings,
    staticFindings: audit.findings,
    supplyFindings,
    supplyEvidence: evidence,
    auditStats: audit.stats,
    parseErrors: project.errors,
    healthSnapshot: null,
    selectedPath,
    selectedFindingId: selectedFinding?.id ?? null,
    blast,
    checkedIds: keepChecked(before.checkedIds, findings),
    sandboxPatch,
    diagnostics: [...before.diagnostics.filter((item) => !item.startsWith('沙盒试修：')), note],
  });

  await get().captureHealth({ compare: true });
  if (depsChanged && dependencies.length > 0) {
    void get().scanSupply();
  }
  return true;
}

export function createRepairActions(set: StoreSet, get: StoreGet): RepairActions {
  return {
    compileContract() {
      const state = get();
      const checked = new Set(state.checkedIds);
      const selected = state.findings.filter((finding) => checked.has(finding.id));
      if (selected.length === 0) {
        // 没有勾选不是错误：告诉用户下一步去哪里，而不是弹一条全局错误。
        notify('还没有勾选风险，无法编译契约', {
          tone: 'warn',
          key: 'compile-empty',
          action: { label: '去风险中心勾选', run: () => get().setView('risks') },
        });
        set({ tab: 'contract' });
        return;
      }
      ensureProvidersRegistered();
      const compiler = contractTargetRegistry.get('contract.trae-solo') ?? contractTargetRegistry.list()[0];
      if (!compiler) {
        set({ error: '没有可用的契约编译器' });
        return;
      }
      try {
        const generatedAt = new Date().toISOString();
        const input: ContractCompileInput = {
          projectLabel: state.source?.label ?? '未命名项目',
          sourceKind: state.source?.kind ?? 'folder',
          generatedAt,
          findings: selected,
          files: state.files,
          graph: state.graph,
          semantic: semanticBundleFor(state, generatedAt, selected.some((finding) => finding.origin === 'semantic')),
        };
        const compiled = compiler.compile(input);
        compiledFrom.set(state.files, compiled);
        const projectId =
          state.source?.projectId ??
          projectIdForSource(state.source ?? { kind: 'folder', label: '未命名项目', detail: '' }, state.files);
        const baseline = healthSnapshotFor(state, projectId);
        const scope = aggregateBlastRadius(selected, state.graph, state.files);
        const fileByPath = new Map(state.files.map((file) => [file.path, file]));
        const scopedPaths = new Set([...scope.targets, ...scope.frozen].map((item) => item.path));
        const session: RepairSession = {
          version: 1,
          projectId,
          contract: compiled,
          generatedAt,
          updatedAt: generatedAt,
          baseline,
          baselineFindings: selected.map(withoutRawSecret),
          scope: { targets: scope.targets, frozen: scope.frozen },
          otherReadOnly: state.files
            .filter((file) => !scopedPaths.has(file.path))
            .map((file) => ({ path: file.path, hash: fnv1a(file.content) })),
          frozen: scope.frozen.map((item) => ({
            path: item.path,
            hash: fnv1a(fileByPath.get(item.path)?.content ?? ''),
          })),
          historyAliases: [...new Set([baseline.key, ...(state.source?.historyAliases ?? [])])],
          verification: null,
        };
        set({
          repairSession: session,
          contract: contractFromRepair(session),
          contractStale: false,
          tab: 'contract',
          view: 'repair',
          error: null,
        });
        void writeRepairSession(session);
        notify(
          `契约已编译 · ${compiled.summary.findings} 条风险 · ${compiled.summary.targets} 个手术靶点 · ${compiled.summary.frozen} 个冻结文件`,
          { tone: 'ok', key: 'compile' },
        );
      } catch (error) {
        set({ error: errorMessage(error) });
        notify(`契约编译失败：${errorMessage(error)}`, { tone: 'danger', key: 'compile' });
      }
    },

    async restoreRepairSession() {
      const state = get();
      const projectId = state.source?.projectId;
      if (!projectId || state.repairSession) return;
      const session = await readRepairSession(projectId);
      const current = get();
      if (!session || current.source?.projectId !== projectId || current.repairSession) return;
      set({
        repairSession: session,
        contract: contractFromRepair(session),
        contractStale: false,
      });
    },

    discardRepairSession() {
      const session = get().repairSession;
      if (session) void clearRepairSession(session.projectId);
      set({ repairSession: null, contract: null, contractStale: false });
    },

    async applySandboxPatch() {
      const state = get();
      const session = state.repairSession;
      if (!session || state.files.length === 0) return;
      const allowedPaths = new Set((session.scope?.targets ?? []).map((target) => target.path));
      if (allowedPaths.size === 0) {
        notify('当前契约没有可写入的手术靶点', { tone: 'warn', key: 'sandbox-patch' });
        return;
      }
      const previews = session.baselineFindings
        .map((finding) => buildFixPreview(finding, state.files))
        .filter((item): item is NonNullable<typeof item> => item !== null);
      if (previews.length === 0) {
        notify('所选风险需要结构化重构，暂无可直接应用的确定性单行补丁；请复制 TRAE 指令执行', {
          tone: 'neutral',
          key: 'sandbox-patch',
        });
        return;
      }

      const result = applyFixPreviews(state.files, previews, allowedPaths);
      if (result.applied.length === 0) {
        notify('未应用任何补丁（目标行已变化或位于冻结边界外）', { tone: 'warn', key: 'sandbox-patch' });
        return;
      }

      const originalFiles = state.sandboxPatch?.originalFiles ?? state.files;
      const sandboxPatch: SandboxPatchState = {
        originalFiles,
        applied: [...(state.sandboxPatch?.applied ?? []), ...result.applied],
        skipped: result.skipped,
        touchedPaths: [...new Set([...(state.sandboxPatch?.touchedPaths ?? []), ...result.touchedPaths])].sort(),
        appliedAt: new Date().toISOString(),
      };

      try {
        const applied = await rescanInMemory(
          result.files,
          sandboxPatch,
          `沙盒试修：已在内存中修补 ${result.applied.length} 处（${result.touchedPaths.length} 个靶点），冻结文件零改动`,
          set,
          get,
        );
        if (!applied) return;
        const latest = get();
        const score = latest.healthSnapshot?.readiness;
        const delta = latest.healthDiff?.readinessDelta;
        const deltaText = typeof delta === 'number' && delta !== 0 ? `（${delta > 0 ? '+' : ''}${delta}）` : '';
        notify(
          `沙盒试修完成 · 已修补 ${result.applied.length} 处${score !== undefined ? ` · 当前就绪分 ${score}${deltaText}` : ''}`,
          { tone: 'ok', key: 'sandbox-patch' },
        );
      } catch (error) {
        notify(`沙盒试修复扫失败：${errorMessage(error)}`, { tone: 'danger', key: 'sandbox-patch' });
      }
    },

    async applyAgentPatches(patches) {
      const state = get();
      if (state.files.length === 0) return null;
      const safe = patches.filter((item) => item.status === 'safe');
      if (safe.length === 0) {
        notify('没有通过护栏校验的可应用补丁', { tone: 'warn', key: 'agent-patch' });
        return null;
      }
      const beforeScore = state.healthSnapshot?.readiness ?? null;
      const beforeBlockers = state.findings.filter((item) => item.severity === 'blocker').length;
      const result = applyValidatedPatches(state.files, safe);
      if (result.appliedCount === 0) {
        notify('目标源码行已变更，未能应用所选补丁', { tone: 'warn', key: 'agent-patch' });
        return null;
      }

      const originalFiles = state.sandboxPatch?.originalFiles ?? state.files;
      const appliedRecords = safe.slice(0, result.appliedCount).map((item) => ({
        findingId: item.id,
        ruleId: item.ruleId,
        file: item.file,
        line: item.line,
        title: item.title,
      }));
      const sandboxPatch: SandboxPatchState = {
        originalFiles,
        applied: [...(state.sandboxPatch?.applied ?? []), ...appliedRecords],
        skipped: state.sandboxPatch?.skipped ?? [],
        touchedPaths: [...new Set([...(state.sandboxPatch?.touchedPaths ?? []), ...result.touchedPaths])].sort(),
        appliedAt: new Date().toISOString(),
      };

      try {
        const applied = await rescanInMemory(
          result.nextFiles,
          sandboxPatch,
          `可视化修复：已应用 ${result.appliedCount} 处守界补丁（${result.touchedPaths.length} 个文件）并完成复扫`,
          set,
          get,
        );
        if (!applied) return null;
        const latest = get();
        const afterScore = latest.healthSnapshot?.readiness ?? null;
        const afterBlockers = latest.findings.filter((item) => item.severity === 'blocker').length;
        notify(
          `可视化修复完成 · 已应用 ${result.appliedCount} 处补丁 · 阻断 ${beforeBlockers} → ${afterBlockers}`,
          { tone: 'ok', key: 'agent-patch' },
        );
        return {
          appliedCount: result.appliedCount,
          touchedPaths: result.touchedPaths,
          beforeScore,
          afterScore,
          beforeBlockers,
          afterBlockers,
        };
      } catch (error) {
        notify(`可视化修复复扫失败：${errorMessage(error)}`, { tone: 'danger', key: 'agent-patch' });
        return null;
      }
    },

    async revertSandboxPatch() {
      const state = get();
      if (!state.sandboxPatch) return;
      try {
        const reverted = await rescanInMemory(
          state.sandboxPatch.originalFiles,
          null,
          '沙盒试修：已还原至试修前的原始源码',
          set,
          get,
        );
        if (reverted) notify('已还原至试修前的原始源码', { tone: 'neutral', key: 'sandbox-patch' });
      } catch (error) {
        notify(`还原原始源码失败：${errorMessage(error)}`, { tone: 'danger', key: 'sandbox-patch' });
      }
    },
  };
}
