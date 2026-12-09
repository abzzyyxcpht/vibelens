import { create } from 'zustand';
import { runAudit } from '../core/audit/engine';
import { presetLabel, resolvePresetRuleIds } from '../core/audit/presets';
import { ensureRulesRegistered } from '../core/audit/rules';
import { getDesktop } from '../core/desktop/client';
import { computeHealthSnapshot } from '../core/health/metrics';
import { appendHealthHistory, diffSnapshots, readHealthSnapshot, writeHealthSnapshot } from '../core/health/snapshot';
import {
  checkDeepAuditAvailability,
  requestDeepAudit,
  toSemanticFindings,
} from '../core/deepAudit/client';
import { buildDeepAuditSlice } from '../core/deepAudit/slice';
import { computeBlastRadius, computePackageBlastRadius } from '../core/graph/blastRadius';
import { buildArchitectureGraph } from '../core/graph/buildGraph';
import { readDataTransfer, readFileList } from '../core/ingest/folder';
import { normalizeFileSet, type RawFile } from '../core/ingest/fileFilter';
import { ingestGithub, parseGithubTarget } from '../core/ingest/github';
import { readZipFile } from '../core/ingest/zip';
import { parseFilesInWorker } from '../core/parsers/workerClient';
import { ensureProvidersRegistered } from '../core/providers/registrySetup';
import { contractTargetRegistry, ruleRegistry } from '../core/registry';
import { collectDependencies, cleanVersion } from '../core/supply/manifests';
import { buildSupplyFindings } from '../core/supply/findings';
import { scanSupplyChain } from '../core/supply/scan';
import type {
  ArchitectureGraph,
  AuditStats,
  BlastRadius,
  CompiledArtifact,
  ContractCompileInput,
  DependencyRef,
  Finding,
  FindingCategory,
  HealthDiff,
  HealthSnapshot,
  LayerId,
  PackageEvidence,
  ParsedFile,
  SemanticAuditBundle,
  Severity,
  SourceDescriptor,
  RulePresetId,
  SourceFile,
  SourceKind,
  SupplyScanResult,
} from '../core/types';
import { loadSampleRawFiles } from '../samples';
import { getSample } from '../samples/manifest';

export type Phase = 'idle' | 'ingesting' | 'parsing' | 'ready' | 'error';
export type DrawerTab = 'defects' | 'blast' | 'contract';
export type WorkspaceView = 'overview' | 'architecture' | 'risks' | 'repair' | 'timeline' | 'launch';
export type ThemeId = 'gallery' | 'darkroom';
export type OverlayId = 'none' | 'rules' | 'passport' | 'health' | 'guide' | 'palette' | 'source' | 'settings';
export type SupplyStatus = 'idle' | 'loading' | 'ready' | 'offline';
export type SemanticStatus = 'idle' | 'running' | 'done' | 'error';
export type SemanticAvailability = 'unknown' | 'checking' | 'available' | 'unavailable';

export interface IngestProgress {
  label: string;
  done: number;
  total: number;
}

export interface ContractView {
  targetId: string;
  label: string;
  contractId: string;
  specPath: string;
  rulesPath: string;
  skillPath?: string;
  artifacts: CompiledArtifact[];
  summary: { findings: number; targets: number; frozen: number; score: number };
  generatedAt: string;
}

export interface DesktopState {
  root: string;
  name: string;
  watching: boolean;
  lastEventAt: string | null;
  lastChanges: string[];
  error: string | null;
}

interface IngestOptions {
  selectPath?: string;
  tab?: DrawerTab;
  notes?: string[];
}

export interface AppState {
  phase: Phase;
  source: SourceDescriptor | null;
  files: SourceFile[];
  parsed: ParsedFile[];
  graph: ArchitectureGraph;
  dependencies: DependencyRef[];
  findings: Finding[];
  staticFindings: Finding[];
  supplyFindings: Finding[];
  semanticFindings: Finding[];
  auditStats: AuditStats | null;
  parseErrors: string[];
  diagnostics: string[];
  progress: IngestProgress | null;
  error: string | null;
  selectedPath: string | null;
  selectedPackageName: string | null;
  selectedFindingId: string | null;
  blast: BlastRadius | null;
  checkedIds: string[];
  tab: DrawerTab;
  severityFilter: Severity | 'all';
  categoryFilter: FindingCategory | 'all';
  supplyEvidence: Record<string, PackageEvidence>;
  supplyStatus: SupplyStatus;
  supplyStats: SupplyScanResult | null;
  semanticAvailability: SemanticAvailability;
  semanticStatus: SemanticStatus;
  semanticModel: string | null;
  semanticRoles: Record<string, string>;
  semanticHints: string[];
  semanticSkill: string;
  semanticSummary: string;
  semanticNotice: string | null;
  semanticStage: string;
  semanticCompression: { sourceChars: number; charCount: number; tokens: number } | null;
  contract: ContractView | null;
  contractStale: boolean;
  rulePreset: RulePresetId;
  healthSnapshot: HealthSnapshot | null;
  healthBaseline: HealthSnapshot | null;
  healthDiff: HealthDiff | null;
  healthBaselineReady: boolean;
  healthDismissed: boolean;
  overlay: OverlayId;
  desktop: DesktopState | null;
  view: WorkspaceView;
  theme: ThemeId;
  setView(view: WorkspaceView): void;
  setTheme(theme: ThemeId): void;

  loadSample(id: string, options?: IngestOptions): Promise<void>;
  ingestFolder(fileList: FileList | File[]): Promise<void>;
  ingestZip(file: File): Promise<void>;
  ingestGithubRepo(input: string): Promise<void>;
  ingestDrop(dataTransfer: DataTransfer): Promise<void>;
  ingestRaw(descriptor: SourceDescriptor, rawFiles: RawFile[], stripRoot: boolean, options?: IngestOptions): Promise<void>;
  ingestDesktopProject(project: VibelensProject): Promise<void>;
  bindDesktopProject(): Promise<void>;
  refreshDesktopProject(): Promise<void>;
  setWatching(enabled: boolean): Promise<void>;
  applyDesktopChanges(paths: string[]): Promise<void>;
  scanSupply(): Promise<void>;
  checkSemanticAvailability(): Promise<void>;
  runSemanticAudit(): Promise<void>;
  reset(): void;
  focusFinding(id: string, options?: { keepTab?: boolean }): void;
  focusNode(path: string): void;
  focusPackage(name: string): void;
  setTab(tab: DrawerTab): void;
  setSeverityFilter(value: Severity | 'all'): void;
  setCategoryFilter(value: FindingCategory | 'all'): void;
  toggleChecked(id: string): void;
  setChecked(ids: string[], checked: boolean): void;
  clearChecked(): void;
  compileContract(): void;
  captureHealth(options?: { compare?: boolean }): Promise<void>;
  setRulePreset(preset: RulePresetId): void;
  dismissHealthDiff(): void;
  setOverlay(overlay: OverlayId): void;
  dismissError(): void;
  dismissDiagnostics(): void;
}

const EMPTY_LAYER_STATS: Record<LayerId, { files: number; loc: number; edges: number }> = {
  ui: { files: 0, loc: 0, edges: 0 },
  logic: { files: 0, loc: 0, edges: 0 },
  data: { files: 0, loc: 0, edges: 0 },
  external: { files: 0, loc: 0, edges: 0 },
};

function initialTheme(): ThemeId {
  try {
    return localStorage.getItem('vibelens.theme') === 'darkroom' ? 'darkroom' : 'gallery';
  } catch {
    return 'gallery';
  }
}

const VIEW_IDS: WorkspaceView[] = ['overview', 'architecture', 'risks', 'repair', 'timeline', 'launch'];

function initialView(): WorkspaceView {
  try {
    const value = localStorage.getItem('vibelens.view') as WorkspaceView | null;
    if (value && VIEW_IDS.includes(value)) return value;
  } catch {
    /* 隐私模式下回到总览 */
  }
  return 'overview';
}

const EMPTY_GRAPH: ArchitectureGraph = {
  nodes: [],
  edges: [],
  cycles: [],
  cycleMembers: [],
  cycleComponentCount: 0,
  cycleFileCount: 0,
  layerStats: EMPTY_LAYER_STATS,
  entryPaths: [],
  unresolved: [],
};

const INITIAL = {
  phase: 'idle' as Phase,
  source: null,
  files: [] as SourceFile[],
  parsed: [] as ParsedFile[],
  graph: EMPTY_GRAPH,
  dependencies: [] as DependencyRef[],
  findings: [] as Finding[],
  staticFindings: [] as Finding[],
  supplyFindings: [] as Finding[],
  semanticFindings: [] as Finding[],
  auditStats: null,
  parseErrors: [] as string[],
  diagnostics: [] as string[],
  progress: null,
  error: null,
  selectedPath: null,
  selectedPackageName: null,
  selectedFindingId: null,
  blast: null,
  checkedIds: [] as string[],
  tab: 'defects' as DrawerTab,
  severityFilter: 'all' as Severity | 'all',
  categoryFilter: 'all' as FindingCategory | 'all',
  supplyEvidence: {} as Record<string, PackageEvidence>,
  supplyStatus: 'idle' as SupplyStatus,
  supplyStats: null,
  semanticAvailability: 'unknown' as SemanticAvailability,
  semanticStatus: 'idle' as SemanticStatus,
  semanticModel: null,
  semanticRoles: {} as Record<string, string>,
  semanticHints: [] as string[],
  semanticSkill: '',
  semanticSummary: '',
  semanticNotice: null,
  semanticStage: '',
  semanticCompression: null,
  contract: null,
  contractStale: false,
  rulePreset: 'full' as RulePresetId,
  healthSnapshot: null,
  healthBaseline: null,
  healthDiff: null,
  healthBaselineReady: false,
  healthDismissed: false,
  overlay: 'none' as OverlayId,
  desktop: null as DesktopState | null,
  view: initialView(),
  theme: initialTheme(),
};

const SEVERITY_RANK: Record<Severity, number> = { blocker: 0, warning: 1, missing: 2 };

function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort(
    (a, b) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
      a.file.localeCompare(b.file) ||
      a.line - b.line ||
      a.ruleId.localeCompare(b.ruleId),
  );
}

function blastForFinding(graph: ArchitectureGraph, files: SourceFile[], finding: Finding): BlastRadius {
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

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '未知错误';
}

export const useAppStore = create<AppState>()((set, get) => ({
  ...INITIAL,

  async ingestRaw(descriptor, rawFiles, stripRoot, options = {}) {
    set({
      ...INITIAL,
      phase: 'ingesting',
      source: descriptor,
      progress: { label: '归一化源码', done: 0, total: rawFiles.length },
      diagnostics: [],
      tab: options.tab ?? 'defects',
    });

    try {
      const normalized = normalizeFileSet(rawFiles, { stripRoot });
      if (normalized.files.length === 0) {
        throw new Error('没有可分析的源码文件（已排除依赖目录、锁文件、二进制与超限文件）');
      }
      const dependencies = collectDependencies(normalized.files);

      set({
        phase: 'parsing',
        files: normalized.files,
        dependencies,
        progress: { label: 'Worker 解析 AST', done: 0, total: normalized.files.length },
      });

      const project = await parseFilesInWorker(normalized.files, (done, total) => {
        set({ progress: { label: 'Worker 解析 AST', done, total } });
      });

      const { graph, pathAliases, aliasSources } = buildArchitectureGraph(normalized.files, project.files, dependencies);
      set({ progress: { label: '规则扫描与建图', done: 0, total: 1 } });
      const audit = runAudit(normalized.files, project.files);

      const diagnostics = [...normalized.diagnostics, ...(options.notes ?? []), ...audit.errors];
      if (pathAliases > 0) {
        diagnostics.push(`已应用 ${pathAliases} 条路径别名（${aliasSources.join(' / ')}）`);
      }
      if (graph.unresolved.length > 0) diagnostics.push(`${graph.unresolved.length} 个相对导入未能解析为项目文件`);
      if (project.errors.length > 0) diagnostics.push(`${project.errors.length} 个文件存在 AST 解析告警`);

      const targetPath =
        options.selectPath && normalized.files.some((file) => file.path === options.selectPath)
          ? options.selectPath
          : null;
      const targetFinding = targetPath
        ? audit.findings.find((finding) => finding.file === targetPath) ?? null
        : null;
      const selectedFinding = targetPath ? targetFinding : null;
      const selectedPath = targetPath ?? null;
      const blast = targetPath
        ? computeBlastRadius(graph, normalized.files, targetPath, targetFinding)
        : null;

      set({
        phase: 'ready',
        source: { ...descriptor, detail: `${normalized.files.length} 文件 · ${dependencies.length} 依赖 · 端侧解析` },
        files: normalized.files,
        parsed: project.files,
        graph,
        dependencies,
        findings: audit.findings,
        staticFindings: audit.findings,
        supplyFindings: [],
        semanticFindings: [],
        auditStats: audit.stats,
        parseErrors: project.errors,
        diagnostics,
        progress: null,
        error: null,
        selectedPath,
        selectedPackageName: null,
        selectedFindingId: selectedFinding?.id ?? null,
        blast,
        tab: options.tab ?? 'defects',
        view: initialView(),
      });

      void get().scanSupply();
      void get().checkSemanticAvailability();
    } catch (error) {
      set({
        phase: get().files.length > 0 ? 'ready' : 'error',
        progress: null,
        error: errorMessage(error),
      });
    }
  },

  async ingestDesktopProject(project) {
    await get().ingestRaw(
      { kind: 'folder', label: `本地项目 · ${project.name}`, detail: '桌面伴生 · 实时监听' },
      project.files,
      false,
      {
        notes: [
          `桌面项目：${project.root}`,
          ...(project.truncated ? ['已达到 400 文件上限，仅分析前 400 个文件'] : []),
        ],
      },
    );
    if (get().files.length === 0) return;
    const source = get().source;
    set({
      source: source ? { ...source, detail: '桌面伴生 · 实时监听' } : source,
      desktop: {
        root: project.root,
        name: project.name,
        watching: true,
        lastEventAt: null,
        lastChanges: [],
        error: null,
      },
    });
  },

  async bindDesktopProject() {
    const bridge = getDesktop();
    if (!bridge) {
      set({ error: '绑定本地项目需要桌面版：请运行 npm run desktop 或安装 Windows 应用' });
      return;
    }
    try {
      const project = await bridge.pickProject();
      if (!project) return;
      await get().ingestDesktopProject(project);
    } catch (error) {
      set({ error: errorMessage(error) });
    }
  },

  async refreshDesktopProject() {
    const bridge = getDesktop();
    const state = get();
    if (!bridge) {
      set({ error: '桌面伴生能力不可用' });
      return;
    }
    if (!state.desktop) {
      set({ error: '请先绑定本地项目' });
      return;
    }
    try {
      const project = await bridge.readProject();
      if (!project) return;
      const desktop = {
        ...state.desktop,
        lastEventAt: new Date().toISOString(),
        lastChanges: [],
        error: null,
      };
      await get().ingestRaw(
        { kind: 'folder', label: `本地项目 · ${project.name}`, detail: '桌面伴生 · 实时监听' },
        project.files,
        false,
        {
          notes: [
            `完整复检：读取 ${project.files.length} 个文件${project.truncated ? '（达到上限）' : ''}`,
          ],
        },
      );
      const source = get().source;
      set({
        desktop,
        source: source ? { ...source, detail: '桌面伴生 · 实时监听' } : source,
      });
    } catch (error) {
      set({ error: errorMessage(error) });
    }
  },

  async setWatching(enabled) {
    const bridge = getDesktop();
    const state = get();
    if (!bridge || !state.desktop) return;
    try {
      const result = await bridge.setWatching(enabled);
      set({ desktop: { ...state.desktop, watching: result.watching } });
    } catch (error) {
      set({ desktop: { ...state.desktop, error: errorMessage(error) } });
    }
  },

  async applyDesktopChanges(paths) {
    const bridge = getDesktop();
    const state = get();
    if (!bridge || !state.desktop || paths.length === 0) return;
    try {
      const delta = await bridge.readChanges(paths);
      if (delta.full) {
        await get().refreshDesktopProject();
        return;
      }
      const normalized = normalizeFileSet(delta.files, { stripRoot: false });
      const changed = normalized.files;
      const removed = new Set(delta.removed);
      if (changed.length === 0 && removed.size === 0) {
        set({
          desktop: {
            ...state.desktop,
            lastEventAt: new Date().toISOString(),
            lastChanges: [...paths],
          },
        });
        return;
      }
      const changedPaths = new Set(changed.map((file) => file.path));
      const nextFiles = [
        ...state.files.filter((file) => !removed.has(file.path) && !changedPaths.has(file.path)),
        ...changed,
      ].sort((a, b) => a.path.localeCompare(b.path));
      if (nextFiles.length === 0) {
        set({
          desktop: {
            ...state.desktop,
            lastEventAt: new Date().toISOString(),
            lastChanges: [...paths],
          },
          diagnostics: [...state.diagnostics, '监听：项目文件已全部移除'],
        });
        return;
      }
      const parsedChanged =
        changed.length > 0
          ? await parseFilesInWorker(changed)
          : { files: [], errors: [], parseMs: 0 };
      const parsedMap = new Map(
        state.parsed
          .filter((file) => !removed.has(file.path) && !changedPaths.has(file.path))
          .map((file) => [file.path, file] as const),
      );
      for (const file of parsedChanged.files) parsedMap.set(file.path, file);
      const nextParsed = [...parsedMap.values()].sort((a, b) => a.path.localeCompare(b.path));
      const dependencies = collectDependencies(nextFiles);
      const { graph } = buildArchitectureGraph(nextFiles, nextParsed, dependencies);
      ensureRulesRegistered();
      const ruleIds = resolvePresetRuleIds(state.rulePreset, ruleRegistry.list());
      const audit = runAudit(nextFiles, nextParsed, { ruleIds });
      const findings = sortFindings([...audit.findings, ...state.supplyFindings, ...state.semanticFindings]);
      const selectedFinding = findings.find((finding) => finding.id === state.selectedFindingId) ?? null;
      const selectedPath =
        state.selectedPath && nextFiles.some((file) => file.path === state.selectedPath)
          ? state.selectedPath
          : null;
      const blast = selectedPath ? computeBlastRadius(graph, nextFiles, selectedPath, selectedFinding) : null;
      const changeSummary = `${changed.length} 个文件更新${removed.size > 0 ? ` · ${removed.size} 个移除` : ''}`;
      set({
        files: nextFiles,
        parsed: nextParsed,
        graph,
        dependencies,
        findings,
        staticFindings: audit.findings,
        auditStats: audit.stats,
        selectedPath,
        selectedFindingId: selectedFinding?.id ?? null,
        blast,
        contractStale: state.contract !== null,
        diagnostics: [
          ...state.diagnostics.filter((item) => !item.startsWith('监听：')),
          `监听：${changeSummary}`,
        ],
        desktop: {
          ...state.desktop,
          lastEventAt: new Date().toISOString(),
          lastChanges: [...new Set([...changedPaths, ...removed])].sort(),
          error: null,
        },
      });
      void get().scanSupply();
      void get().captureHealth({ compare: true });
    } catch (error) {
      set({
        desktop: state.desktop ? { ...state.desktop, error: errorMessage(error) } : null,
        error: `监听增量分析失败：${errorMessage(error)}`,
      });
    }
  },

  async loadSample(id, options = {}) {
    const descriptor = getSample(id);
    if (!descriptor) {
      set({ error: `未知样本：${id}` });
      return;
    }
    set({ phase: 'ingesting', progress: { label: '载入内置样本', done: 0, total: 1 } });
    try {
      const rawFiles = await loadSampleRawFiles(id);
      await get().ingestRaw(
        { kind: 'sample', label: descriptor.title, detail: descriptor.stack, sampleId: id },
        rawFiles,
        false,
        options,
      );
    } catch (error) {
      set({ phase: 'error', progress: null, error: errorMessage(error) });
    }
  },

  async ingestFolder(fileList) {
    try {
      const rawFiles = await readFileList(fileList);
      const root = rawFiles[0]?.path.split('/')[0] ?? '本地文件夹';
      await get().ingestRaw(
        { kind: 'folder', label: `文件夹 · ${root}`, detail: '源码不离本地' },
        rawFiles,
        true,
      );
    } catch (error) {
      set({ error: errorMessage(error) });
    }
  },

  async ingestZip(file) {
    set({ phase: 'ingesting', progress: { label: '解包 ZIP', done: 0, total: 1 } });
    try {
      const rawFiles = await readZipFile(file);
      await get().ingestRaw(
        { kind: 'zip', label: `ZIP · ${file.name}`, detail: '源码不离本地' },
        rawFiles,
        true,
      );
    } catch (error) {
      set({ phase: 'error', progress: null, error: errorMessage(error) });
    }
  },

  async ingestGithubRepo(input) {
    const target = parseGithubTarget(input);
    if (!target) {
      set({ error: '无法识别 GitHub 仓库地址，请输入 owner/repo 或完整仓库 URL' });
      return;
    }
    set({
      phase: 'ingesting',
      progress: { label: '读取 GitHub 文件树', done: 0, total: 1 },
      error: null,
    });
    try {
      const result = await ingestGithub(target, (progress) => {
        set({ progress: { label: progress.message, done: progress.done, total: progress.total } });
      });
      await get().ingestRaw(
        {
          kind: 'github',
          label: result.label,
          detail: '公开仓库 · 只读',
          repo: `${target.owner}/${target.repo}`,
        },
        result.files,
        false,
        { notes: result.notes },
      );
    } catch (error) {
      set({
        phase: get().files.length > 0 ? 'ready' : 'error',
        progress: null,
        error: errorMessage(error),
      });
    }
  },

  async ingestDrop(dataTransfer) {
    try {
      const payload = await readDataTransfer(dataTransfer);
      if (!payload) {
        set({ error: '未识别拖拽内容，请拖入文件夹、ZIP 或源码文件' });
        return;
      }
      if (payload.kind === 'zip' && payload.file) {
        await get().ingestZip(payload.file);
        return;
      }
      await get().ingestRaw(
        { kind: 'folder', label: `拖拽 · ${payload.label}`, detail: '源码不离本地' },
        payload.files,
        true,
      );
    } catch (error) {
      set({ error: errorMessage(error) });
    }
  },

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
      const findings = sortFindings([...latest.staticFindings, ...supplyFindings, ...latest.semanticFindings]);
      const checked = latest.checkedIds.filter((id) => findings.some((finding) => finding.id === id));
      set({
        supplyEvidence: result.evidence,
        supplyStatus: result.degraded ? 'offline' : 'ready',
        supplyStats: result,
        supplyFindings,
        findings,
        checkedIds: checked,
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
    set({
      semanticAvailability: availability.enabled ? 'available' : 'unavailable',
      semanticModel: availability.model ?? null,
    });
    if (!availability.enabled) {
      set({
        semanticStatus: 'idle',
        semanticNotice: '未配置服务端语义深诊代理，当前保持确定性引擎模式',
      });
      return;
    }
    try {
      const slice = buildDeepAuditSlice(
        state.files,
        state.parsed,
        state.graph,
        state.findings,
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
      const findings = sortFindings([...latest.staticFindings, ...latest.supplyFindings, ...semanticFindings]);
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
        checkedIds: latest.checkedIds.filter((id) => findings.some((finding) => finding.id === id)),
        tab: 'defects',
      });
    } catch (error) {
      if (get().files !== filesRef) return;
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
    const snapshot = computeHealthSnapshot({
      label: state.source?.label ?? '未命名项目',
      files: state.files,
      graph: state.graph,
      findings: state.findings,
      dependencies: state.dependencies,
      supplyDegraded: state.supplyStatus === 'offline',
      preset: state.rulePreset,
    });
    // 同一项目（路径集合指纹）只保留一份基线；重复接入固定对比上一次落盘结果。
    const baseline =
      state.healthBaseline && state.healthBaseline.key === snapshot.key
        ? state.healthBaseline
        : await readHealthSnapshot(snapshot.key);
    await writeHealthSnapshot(snapshot);
    await appendHealthHistory(snapshot);
    if (get().files.length === 0 || get().source?.label !== snapshot.label) return;
    set({
      healthSnapshot: snapshot,
      healthBaseline: baseline,
      healthBaselineReady: baseline !== null,
      healthDiff: compare && baseline ? diffSnapshots(baseline, snapshot) : state.healthDiff,
      healthDismissed: compare ? false : state.healthDismissed,
    });
  },

  setRulePreset(preset) {
    const state = get();
    if (state.files.length === 0) {
      set({ rulePreset: preset });
      return;
    }
    ensureRulesRegistered();
    const ruleIds = resolvePresetRuleIds(preset, ruleRegistry.list());
    const audit = runAudit(state.files, state.parsed, { ruleIds });
    const findings = sortFindings([...audit.findings, ...state.supplyFindings, ...state.semanticFindings]);
    const kept = findings.find((finding) => finding.id === state.selectedFindingId) ?? null;
    set({
      rulePreset: preset,
      staticFindings: audit.findings,
      auditStats: audit.stats,
      findings,
      checkedIds: state.checkedIds.filter((id) => findings.some((finding) => finding.id === id)),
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

  setOverlay(overlay) {
    set({ overlay });
  },

  setView(view) {
    set({ view });
    try {
      localStorage.setItem('vibelens.view', view);
    } catch {
      /* 本地存储不可用时只保留当前会话 */
    }
  },

  setTheme(theme) {
    try {
      localStorage.setItem('vibelens.theme', theme);
    } catch {
      /* 隐私模式下只保留当前会话 */
    }
    if (typeof document !== 'undefined') document.documentElement.dataset.theme = theme;
    set({ theme });
  },

  reset() {
    set({ ...INITIAL });
  },

  focusFinding(id, options = {}) {
    const state = get();
    const finding = state.findings.find((item) => item.id === id);
    if (!finding) return;
    const blast = blastForFinding(state.graph, state.files, finding);
    set({
      selectedFindingId: finding.id,
      selectedPath: finding.file,
      selectedPackageName: finding.scope.packageName ?? null,
      blast,
      tab: options.keepTab ? state.tab : 'blast',
    });
  },

  focusNode(path) {
    const state = get();
    if (!state.graph.nodes.some((node) => node.kind === 'file' && node.path === path)) return;
    const finding = state.findings.find((item) => item.file === path) ?? null;
    const blast = computeBlastRadius(state.graph, state.files, path, finding);
    set({
      selectedPath: path,
      selectedPackageName: null,
      selectedFindingId: finding?.id ?? null,
      blast,
      tab: 'blast',
    });
  },

  focusPackage(name) {
    const state = get();
    const packageNode = state.graph.nodes.find((node) => node.kind === 'package' && node.path === name);
    if (!packageNode) return;
    const evidence = Object.values(state.supplyEvidence).find(
      (item) => item.packageName === name && item.ecosystem === packageNode.packageInfo?.ecosystem,
    );
    const finding =
      state.findings.find(
        (item) => item.scope.kind === 'package' && item.scope.packageName === name,
      ) ?? null;
    const mode =
      finding?.scope.packageFix ??
      (evidence && (!evidence.found || evidence.reasons.some((reason) => /抢注|仿冒|幻觉/.test(reason)))
        ? 'remove'
        : 'upgrade');
    const blast = computePackageBlastRadius(state.graph, state.files, name, mode, finding);
    set({
      selectedPath: null,
      selectedPackageName: name,
      selectedFindingId: finding?.id ?? null,
      blast,
      tab: 'blast',
    });
  },

  setTab(tab) {
    set({ tab });
  },

  setSeverityFilter(value) {
    set({ severityFilter: value });
  },

  setCategoryFilter(value) {
    set({ categoryFilter: value });
  },

  toggleChecked(id) {
    const current = get().checkedIds;
    const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
    set({ checkedIds: next, contractStale: get().contract !== null });
  },

  setChecked(ids, checked) {
    const current = new Set(get().checkedIds);
    for (const id of ids) {
      if (checked) current.add(id);
      else current.delete(id);
    }
    set({ checkedIds: [...current].sort(), contractStale: get().contract !== null });
  },

  clearChecked() {
    set({ checkedIds: [], contractStale: get().contract !== null });
  },

  compileContract() {
    const state = get();
    const selected = state.findings.filter((finding) => state.checkedIds.includes(finding.id));
    if (selected.length === 0) {
      set({ error: '至少勾选一条缺陷才能编译契约', tab: 'contract' });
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
      const semantic: SemanticAuditBundle | undefined =
        state.semanticStatus === 'done'
          ? {
              model: state.semanticModel ?? undefined,
              nodeRoles: state.semanticRoles,
              contractHints: state.semanticHints,
              skillMarkdown: state.semanticSkill,
              generatedAt,
            }
          : undefined;
      const input: ContractCompileInput = {
        projectLabel: state.source?.label ?? '未命名项目',
        sourceKind: (state.source?.kind ?? 'folder') as SourceKind,
        generatedAt,
        findings: selected,
        files: state.files,
        graph: state.graph,
        semantic,
      };
      const compiled = compiler.compile(input);
      set({
        contract: {
          targetId: compiled.targetId,
          label: compiled.label,
          contractId: compiled.contractId,
          specPath: compiled.specPath,
          rulesPath: compiled.rulesPath,
          skillPath: compiled.skillPath,
          artifacts: compiled.artifacts,
          summary: compiled.summary,
          generatedAt,
        },
        contractStale: false,
        tab: 'contract',
        view: 'repair',
        error: null,
      });
    } catch (error) {
      set({ error: errorMessage(error) });
    }
  },

  dismissError() {
    set({ error: null });
  },

  dismissDiagnostics() {
    set({ diagnostics: [] });
  },
}));
