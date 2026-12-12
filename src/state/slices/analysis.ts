import { presetLabel } from '../../core/audit/presets';
import {
  checkDeepAuditAvailability,
  requestDeepAudit,
  toSemanticFindings,
} from '../../core/deepAudit/client';
import { buildDeepAuditSlice } from '../../core/deepAudit/slice';
import { appendHealthHistory, diffSnapshots, readHealthSnapshot, writeHealthSnapshot } from '../../core/health/snapshot';
import { collectParseCoverage } from '../../core/health/parseCoverage';
import { writeRepairSession } from '../../core/health/repairStore';
import { verifyRepair, type EvidenceState } from '../../core/health/verification';
import { buildSupplyFindings } from '../../core/supply/findings';
import { cleanVersion } from '../../core/supply/manifests';
import { scanSupplyChain } from '../../core/supply/scan';
import type { HealthSnapshot, RepairSession } from '../../core/types';
import { notify } from '../toast';
import {
  blastForFinding,
  compiledFrom,
  errorMessage,
  healthSnapshotFor,
  keepChecked,
  mergeFindings,
  runPresetAudit,
} from '../storeHelpers';
import type { AnalysisActions, AppState, StoreGet, StoreSet } from '../storeTypes';

/** 修复会话复检：对比基线与当前结果，判断风险是否清零、冻结文件是否被改动。 */
function verifySession(state: AppState, session: RepairSession, snapshot: HealthSnapshot): RepairSession {
  const needsSupply =
    state.dependencies.length > 0 || session.baselineFindings.some((finding) => finding.origin === 'supply');
  const supplyEvidence: EvidenceState = !needsSupply
    ? 'not-required'
    : state.supplyStatus === 'ready'
      ? 'ready'
      : state.supplyStatus === 'offline'
        ? 'degraded'
        : 'pending';
  const needsSemantic = session.baselineFindings.some((finding) => finding.origin === 'semantic');
  const semanticEvidence: EvidenceState = !needsSemantic
    ? 'not-required'
    : state.semanticStatus === 'done'
      ? 'done'
      : 'pending';
  const coverage = snapshot.parseCoverage ?? collectParseCoverage(state.files, state.parsed);
  const verification = verifyRepair({
    baselineFindings: session.baselineFindings,
    baselineProjectFindingIds: session.baseline.findingIds,
    baselineFindingCount: session.baseline.findings,
    baselinePaths: session.baseline.filePaths,
    currentFindings: state.findings.filter((finding) => finding.origin !== 'semantic' || needsSemantic),
    incompleteParsePaths: [...coverage.unavailable, ...coverage.recovered],
    baselineFiles: [],
    currentFiles: state.files,
    frozen: [...session.frozen, ...(session.otherReadOnly ?? [])],
    baselinePreset: session.baseline.preset,
    currentPreset: state.rulePreset,
    baselineReadiness: session.baseline.readiness,
    currentReadiness: snapshot.readiness,
    supplyEvidence,
    semanticEvidence,
  });
  return { ...session, verification, updatedAt: snapshot.capturedAt };
}

export function createAnalysisActions(set: StoreSet, get: StoreGet): AnalysisActions {
  return {
    async scanSupply() {
      const state = get();
      if (state.dependencies.length === 0) {
        set({ supplyStatus: 'idle', supplyEvidence: {}, supplyFindings: [] });
        void get().captureHealth();
        return;
      }
      set({ supplyStatus: 'loading' });
      const filesRef = state.files;
      const queries = state.dependencies.map((dependency) => ({
        name: dependency.name,
        ecosystem: dependency.ecosystem,
        version: cleanVersion(dependency.version),
      }));
      try {
        const result = await scanSupplyChain(queries);
        if (get().files !== filesRef) return;
        const latest = get();
        const supplyFindings = buildSupplyFindings(state.dependencies, result.evidence);
        const findings = mergeFindings(latest.staticFindings, supplyFindings, latest.semanticFindings);
        set({
          supplyEvidence: result.evidence,
          supplyStatus: result.degraded ? 'offline' : 'ready',
          supplyStats: result,
          supplyFindings,
          findings,
          checkedIds: keepChecked(latest.checkedIds, findings),
        });
      } catch (error) {
        if (get().files !== filesRef) return;
        set({
          supplyStatus: 'offline',
          supplyStats: {
            evidence: {},
            degraded: true,
            cached: 0,
            network: 0,
            errors: [errorMessage(error)],
            scannedAt: new Date().toISOString(),
          },
        });
      }
      if (get().files === filesRef) void get().captureHealth();
    },

    async checkSemanticAvailability() {
      if (get().semanticStatus === 'running' || get().semanticAvailability === 'checking') return;
      set({ semanticAvailability: 'checking' });
      const availability = await checkDeepAuditAvailability();
      set({
        semanticAvailability: availability.enabled ? 'available' : 'unavailable',
        semanticModel: availability.model ?? null,
      });
    },

    async runSemanticAudit() {
      const state = get();
      if (state.files.length === 0) {
        set({ semanticNotice: '先接入源码，再触发语义深诊' });
        return;
      }
      set({ semanticStatus: 'running', semanticNotice: null, semanticStage: '构建 AST 预切片' });
      const filesRef = state.files;
      const availability = await checkDeepAuditAvailability();
      if (get().files !== filesRef) return;
      set({
        semanticAvailability: availability.enabled ? 'available' : 'unavailable',
        semanticModel: availability.model ?? null,
      });
      if (!availability.enabled) {
        set({
          semanticStatus: 'idle',
          semanticNotice: '未配置服务端语义深诊代理，当前保持确定性引擎模式',
        });
        notify('语义代理未配置，可继续使用本地分析。', { tone: 'neutral' });
        return;
      }
      try {
        const slice = buildDeepAuditSlice(
          state.files,
          state.parsed,
          state.graph,
          state.staticFindings,
          state.source?.label ?? '未命名项目',
        );
        set({
          semanticStage: '请求同源代理',
          semanticCompression: {
            sourceChars: slice.sourceChars,
            charCount: slice.charCount,
            tokens: slice.estimatedTokens,
          },
        });
        const response = await requestDeepAudit(slice);
        if (get().files !== filesRef) return;
        set({ semanticStage: '解析模型 JSON 与汇入' });
        const latest = get();
        const semanticFindings = toSemanticFindings(response);
        const findings = mergeFindings(latest.staticFindings, latest.supplyFindings, semanticFindings);
        const nodeRoles: Record<string, string> = {};
        for (const note of response.nodes) nodeRoles[note.file] = note.role;
        set({
          semanticFindings,
          semanticRoles: nodeRoles,
          semanticHints: response.contractHints,
          semanticSkill: response.skillMarkdown,
          semanticSummary: response.summary,
          semanticStatus: 'done',
          semanticStage: '',
          semanticAvailability: 'available',
          findings,
          checkedIds: keepChecked(latest.checkedIds, findings),
          tab: 'defects',
        });
        notify(`收到 ${semanticFindings.length} 条 AI 研判，详见风险中心。`, { tone: 'neutral' });
      } catch (error) {
        if (get().files !== filesRef) return;
        notify('语义请求失败，可在更多菜单中重试。', { tone: 'danger' });
        set({
          semanticStatus: 'error',
          semanticStage: '',
          semanticNotice: `语义深诊暂不可用，已保留确定性结果（${errorMessage(error)}）`,
        });
      }
    },

    async captureHealth(options = {}) {
      const state = get();
      if (state.files.length === 0) return;
      const compare = options.compare !== false;
      const snapshot = healthSnapshotFor(state);
      // 同一项目（路径集合指纹）只保留一份基线；重复接入固定对比上一次落盘结果。
      const storedBaseline =
        state.healthBaseline && state.healthBaseline.key === snapshot.key
          ? state.healthBaseline
          : await readHealthSnapshot(snapshot.key);
      const baseline =
        storedBaseline &&
        (storedBaseline.projectId
          ? storedBaseline.projectId === snapshot.projectId
          : storedBaseline.label === snapshot.label)
          ? storedBaseline
          : null;
      await writeHealthSnapshot(snapshot);
      await appendHealthHistory(snapshot);
      if (get().files !== state.files || get().findings !== state.findings) return;
      set({
        healthSnapshot: snapshot,
        healthBaseline: baseline,
        healthBaselineReady: baseline !== null,
        healthDiff: compare && baseline ? diffSnapshots(baseline, snapshot) : state.healthDiff,
        healthDismissed: compare ? false : state.healthDismissed,
      });

      const latest = get();
      const session = latest.repairSession;
      if (!session || session.projectId !== snapshot.projectId || compiledFrom.get(latest.files) === session.contract) {
        return;
      }
      const updated = verifySession(latest, session, snapshot);
      set({ repairSession: updated });
      void writeRepairSession(updated);
    },

    setRulePreset(preset) {
      const state = get();
      if (state.files.length === 0) {
        set({ rulePreset: preset });
        return;
      }
      const audit = runPresetAudit(state.files, state.parsed, preset);
      const findings = mergeFindings(audit.findings, state.supplyFindings, state.semanticFindings);
      const kept = findings.find((finding) => finding.id === state.selectedFindingId) ?? null;
      set({
        rulePreset: preset,
        staticFindings: audit.findings,
        auditStats: audit.stats,
        findings,
        checkedIds: keepChecked(state.checkedIds, findings),
        selectedFindingId: kept?.id ?? null,
        selectedPath: kept?.file ?? state.selectedPath,
        blast: kept ? blastForFinding(state.graph, state.files, kept) : null,
        contractStale: state.contract !== null,
        diagnostics: [
          ...state.diagnostics.filter((item) => !item.startsWith('规则集')),
          `规则集已切换为「${presetLabel(preset)}」，重跑命中 ${audit.findings.length} 项`,
        ],
      });
      void get().captureHealth({ compare: false });
    },

    dismissHealthDiff() {
      set({ healthDismissed: true });
    },
  };
}
