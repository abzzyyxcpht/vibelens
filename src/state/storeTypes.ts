import type { StoreApi } from 'zustand';
import type { ValidatedAgentPatch } from '../core/agent/patchEngine';
import type { ModelProviderConfig } from '../core/agent/providers';
import type { AppliedPatch, SkippedPatch } from '../core/compiler/fixPreview';
import type { RawFile } from '../core/ingest/fileFilter';
import type {
  ArchitectureGraph,
  AuditStats,
  BlastRadius,
  CompiledArtifact,
  DependencyRef,
  Finding,
  FindingCategory,
  HealthDiff,
  HealthSnapshot,
  PackageEvidence,
  ParsedFile,
  RepairSession,
  RulePresetId,
  Severity,
  SourceDescriptor,
  SourceFile,
  SupplyScanResult,
} from '../core/types';
import type { WorkspaceView } from './workspaceHistory';

export type Phase = 'idle' | 'ingesting' | 'parsing' | 'ready' | 'error';
export type DrawerTab = 'defects' | 'blast' | 'contract';
export type { WorkspaceView } from './workspaceHistory';
export type ThemeId = 'gallery' | 'darkroom' | 'system';
export type SettingsTabId = 'appearance' | 'model' | 'display' | 'workspace' | 'privacy' | 'shortcuts' | 'about';
export type OverlayId =
  | 'none'
  | 'rules'
  | 'passport'
  | 'health'
  | 'guide'
  | 'palette'
  | 'source'
  | 'settings'
  | 'simulate'
  | 'paste'
  | 'paste-recheck'
  | 'capsule'
  | 'shortcuts';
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

export interface IngestOptions {
  keepGuide?: boolean;
  selectPath?: string;
  tab?: DrawerTab;
  notes?: string[];
}

export interface SimulationSeed {
  path: string;
  mode: 'remove-node' | 'isolate-file' | 'move-layer' | 'remove-edge';
  edgeId?: string;
}

export interface SandboxPatchState {
  originalFiles: SourceFile[];
  applied: AppliedPatch[];
  skipped: SkippedPatch[];
  touchedPaths: string[];
  appliedAt: string;
}

/** 纯数据部分：可被 INITIAL 完整描述、可被 reset 恢复。 */
export interface AppData {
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
  sourcePathOverride: string | null;
  sourceLineOverride: number | null;
  ruleFocus: string | null;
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
  repairSession: RepairSession | null;
  sandboxPatch: SandboxPatchState | null;
  rulePreset: RulePresetId;
  healthSnapshot: HealthSnapshot | null;
  healthBaseline: HealthSnapshot | null;
  healthDiff: HealthDiff | null;
  healthBaselineReady: boolean;
  healthDismissed: boolean;
  overlay: OverlayId;
  settingsTab: SettingsTabId;
  modelConfig: ModelProviderConfig;
  simulationSeed: SimulationSeed | null;
  desktop: DesktopState | null;
  view: WorkspaceView;
  theme: ThemeId;
}

/** 接入：样本、文件夹、ZIP、GitHub、拖拽与单段代码快检。 */
export interface IngestActions {
  loadSample(id: string, options?: IngestOptions): Promise<void>;
  ingestFolder(fileList: FileList | File[]): Promise<void>;
  ingestZip(file: File): Promise<void>;
  ingestGithubRepo(input: string): Promise<void>;
  ingestDrop(dataTransfer: DataTransfer): Promise<void>;
  ingestSnippet(filename: string, code: string, recheck?: boolean): Promise<void>;
  ingestRaw(descriptor: SourceDescriptor, rawFiles: RawFile[], stripRoot: boolean, options?: IngestOptions): Promise<boolean>;
}

/** 桌面伴生：绑定、完整复检、监听与增量重解析。 */
export interface DesktopActions {
  ingestDesktopProject(project: VibelensProject): Promise<void>;
  bindDesktopProject(): Promise<void>;
  refreshDesktopProject(): Promise<void>;
  setWatching(enabled: boolean): Promise<void>;
  applyDesktopChanges(paths: string[]): Promise<void>;
}

/** 分析增强：供应链、语义深诊、健康快照与规则集。 */
export interface AnalysisActions {
  scanSupply(): Promise<void>;
  checkSemanticAvailability(): Promise<void>;
  runSemanticAudit(): Promise<void>;
  captureHealth(options?: { compare?: boolean }): Promise<void>;
  setRulePreset(preset: RulePresetId): void;
  dismissHealthDiff(): void;
}

/** 工作区导航、选择、筛选、浮层与外观。 */
export interface WorkspaceActions {
  openSource(path: string, line?: number): void;
  openRule(id: string): void;
  openSimulation(seed?: SimulationSeed): void;
  setView(view: WorkspaceView): void;
  setTheme(theme: ThemeId): void;
  reset(): void;
  focusFinding(id: string, options?: { keepTab?: boolean }): void;
  focusNode(path: string): void;
  focusPackage(name: string): void;
  setTab(tab: DrawerTab): void;
  /** 清除当前选中的节点 / 风险与冲击波，回到全貌；Esc 的第二层。 */
  clearSelection(): void;
  setSeverityFilter(value: Severity | 'all'): void;
  setCategoryFilter(value: FindingCategory | 'all'): void;
  toggleChecked(id: string): void;
  setChecked(ids: string[], checked: boolean): void;
  clearChecked(): void;
  setOverlay(overlay: OverlayId): void;
  openSettings(tab?: SettingsTabId): void;
  setModelConfig(config: ModelProviderConfig): void;
  dismissError(): void;
  dismissDiagnostics(): void;
}

export interface AgentPatchApplySummary {
  appliedCount: number;
  touchedPaths: string[];
  beforeScore: number | null;
  afterScore: number | null;
  beforeBlockers: number;
  afterBlockers: number;
}

/** 修复契约：编译、恢复、丢弃修复会话，以及内存沙盒试修与复检。 */
export interface RepairActions {
  compileContract(): void;
  restoreRepairSession(): Promise<void>;
  discardRepairSession(): void;
  applySandboxPatch(): Promise<void>;
  applyAgentPatches(patches: ValidatedAgentPatch[]): Promise<AgentPatchApplySummary | null>;
  revertSandboxPatch(): Promise<void>;
}

export interface AppState
  extends AppData,
    IngestActions,
    DesktopActions,
    AnalysisActions,
    WorkspaceActions,
    RepairActions {}

export type StoreSet = StoreApi<AppState>['setState'];
export type StoreGet = StoreApi<AppState>['getState'];
