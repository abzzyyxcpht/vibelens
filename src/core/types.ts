/** 码镜 VibeLens 核心数据契约 — 唯一事实来源，修订前先改 docs/SPEC.md */

export type FileLanguage =
  | 'js'
  | 'ts'
  | 'jsx'
  | 'tsx'
  | 'vue'
  | 'python'
  | 'go'
  | 'css'
  | 'html'
  | 'json'
  | 'markdown'
  | 'rules'
  | 'sql'
  | 'other';

export type LayerId = 'ui' | 'logic' | 'data' | 'external';

export const LAYER_ORDER: LayerId[] = ['ui', 'logic', 'data', 'external'];

export const LAYER_LABEL: Record<LayerId, string> = {
  ui: 'UI 门面',
  logic: '业务逻辑',
  data: '数据存储',
  external: '外部连接',
};

export const LAYER_CODE: Record<LayerId, string> = {
  ui: 'UI',
  logic: 'LOGIC',
  data: 'DATA',
  external: 'EXT',
};

export type SourceKind = 'sample' | 'folder' | 'zip' | 'github' | 'snippet';

export interface SourceDescriptor {
  kind: SourceKind;
  label: string;
  detail: string;
  /** GitHub 来源的 owner/repo，用于生成分享链接；其他来源为空。 */
  repo?: string;
  /** 内置样本 id，用于生成分享链接。 */
  sampleId?: string;
  /** 稳定项目身份；普通 Web 文件集可退化为当前 revision。 */
  projectId?: string;
  /** 当前项目已知的旧路径 revision，用于历史兼容回读。 */
  historyAliases?: string[];
}

export interface SourceFile {
  path: string;
  content: string;
  bytes: number;
  language: FileLanguage;
}

export interface ImportedSymbol {
  name: string;
  alias: string;
  kind: 'named' | 'default' | 'namespace' | 'side-effect';
}

export interface ImportRef {
  specifier: string;
  line: number;
  kind: 'static' | 'dynamic' | 'require' | 'reexport';
  symbols: ImportedSymbol[];
}

export interface ExportRef {
  name: string;
  kind: 'named' | 'default' | 'reexport' | 'all';
  line: number;
  source?: string;
}

export type DomSinkKind =
  | 'innerHTML'
  | 'outerHTML'
  | 'insertAdjacentHTML'
  | 'document.write'
  | 'dangerouslySetInnerHTML'
  | 'eval'
  | 'new-function'
  | 'postMessage-wildcard'
  | 'javascript-url';

export interface DomSink {
  kind: DomSinkKind;
  line: number;
  snippet: string;
}

export interface JsxAttributeInfo {
  name: string;
  value: string | null;
  line: number;
}

export interface JsxElementInfo {
  name: string;
  line: number;
  attributes: JsxAttributeInfo[];
}

export interface FunctionShape {
  name: string;
  line: number;
  shape: 'empty' | 'console-only' | 'return-null' | 'throw-not-implemented';
}

export interface CssDeclaration {
  property: string;
  value: string;
  selector: string;
  line: number;
}

export interface NetworkEndpoint {
  method: string;
  url: string;
  line: number;
}

export interface NetworkRoute {
  method: string;
  path: string;
  line: number;
}

export interface ParsedFile {
  path: string;
  language: FileLanguage;
  loc: number;
  imports: ImportRef[];
  exports: ExportRef[];
  calls: { callee: string; line: number }[];
  domSinks: DomSink[];
  jsxTexts: { text: string; line: number }[];
  jsxElements: JsxElementInfo[];
  functions: FunctionShape[];
  comments: { text: string; line: number }[];
  css?: CssDeclaration[];
  endpoints?: NetworkEndpoint[];
  routes?: NetworkRoute[];
  hasJsx: boolean;
  parseError?: string;
  /** 缺省为专用适配器正常返回；text-only 表示此类型使用通用文本规则。 */
  parseStatus?: 'failed' | 'recovered' | 'text-only';
}

export interface ParsedProject {
  files: ParsedFile[];
  errors: string[];
  parseMs: number;
}

export interface ArchitectureNode {
  id: string;
  path: string;
  kind: 'file' | 'package';
  layer: LayerId;
  layerReason: string;
  loc: number;
  fanIn: number;
  fanOut: number;
  hasJsx: boolean;
  packageInfo?: PackageInfo;
}

export interface PackageInfo {
  name: string;
  ecosystem: Ecosystem;
  requestedVersion: string;
  manifestPath: string;
  line: number;
  declared: boolean;
}

export interface ArchitectureEdge {
  id: string;
  from: string;
  to: string;
  kind: 'import' | 'reexport' | 'style' | 'asset' | 'package';
  symbols: string[];
  line: number;
}

export interface ArchitectureGraph {
  nodes: ArchitectureNode[];
  edges: ArchitectureEdge[];
  cycles: string[][];
  cycleMembers: string[];
  cycleComponentCount: number;
  cycleFileCount: number;
  layerStats: Record<LayerId, { files: number; loc: number; edges: number }>;
  entryPaths: string[];
  unresolved: { from: string; specifier: string; line: number }[];
}

export type Ecosystem = 'npm' | 'PyPI' | 'Go';

export interface DependencyRef {
  name: string;
  version: string;
  ecosystem: Ecosystem;
  manifestPath: string;
  line: number;
  section: string;
}

export type Severity = 'blocker' | 'warning' | 'missing';

export const SEVERITY_LABEL: Record<Severity, string> = {
  blocker: '阻断',
  warning: '警示',
  missing: '缺失',
};

export const SEVERITY_ORDER: Severity[] = ['blocker', 'warning', 'missing'];

export type FindingCategory = 'secret' | 'permission' | 'xss' | 'deploy' | 'hollow' | 'visual' | 'dependency' | 'logic';

export const CATEGORY_LABEL: Record<FindingCategory, string> = {
  secret: '密钥泄露',
  permission: '权限裸奔',
  xss: '注入风险',
  deploy: '部署崩坏',
  hollow: '空壳代码',
  visual: '视觉 AI 味',
  dependency: '供应链风险',
  logic: '语义逻辑漏洞',
};

export type FindingOrigin = 'static' | 'supply' | 'semantic';

export interface FindingScope {
  kind: 'file' | 'symbol' | 'config' | 'literal' | 'package';
  symbols?: string[];
  literal?: string;
  relatedFiles?: string[];
  packageName?: string;
  ecosystem?: Ecosystem;
  packageFix?: 'upgrade' | 'remove';
}

export interface Finding {
  id: string;
  ruleId: string;
  category: FindingCategory;
  cwe: string;
  severity: Severity;
  confidence: 'high' | 'medium';
  title: string;
  detail: string;
  file: string;
  line: number;
  column: number;
  excerpt: string;
  suggestion: string;
  scope: FindingScope;
  origin: FindingOrigin;
  supply?: FindingSupplyInfo;
}

export interface FindingSupplyInfo {
  packageName: string;
  ecosystem: Ecosystem;
  requestedVersion: string;
  resolvedVersion?: string;
  latestVersion?: string;
  safeVersion?: string;
  licenses: string[];
  scorecard?: number;
  vulnerabilities: { id: string; severity: string; fixed?: string }[];
  reasons: string[];
}

export interface RuleHit {
  line: number;
  column?: number;
  excerpt: string;
  detail: string;
  suggestion: string;
  symbols?: string[];
  literal?: string;
  relatedFiles?: string[];
  confidence?: 'high' | 'medium';
}

export interface ProjectFacts {
  allPaths: string[];
  parsedByPath: Map<string, ParsedFile>;
  contentByPath: Map<string, string>;
  dependencyNames: Set<string>;
  importedPackages: Set<string>;
  entryHtmlPath: string | null;
  hasViteConfig: boolean;
}

export interface RuleContext {
  file: SourceFile;
  parsed: ParsedFile | null;
  facts: ProjectFacts;
}

export interface AuditRule {
  id: string;
  title: string;
  category: FindingCategory;
  cwe: string;
  severity: Severity;
  confidence: 'high' | 'medium';
  description: string;
  filePatterns: RegExp[];
  run(ctx: RuleContext): RuleHit[];
}

export interface AuditStats {
  scannedFiles: number;
  ruleCount: number;
  durationMs: number;
  bySeverity: Record<Severity, number>;
  byCategory: Record<FindingCategory, number>;
}

export interface AuditResult {
  findings: Finding[];
  stats: AuditStats;
  errors: string[];
}

export interface SurgicalTarget {
  path: string;
  reason: string;
  findingIds: string[];
}

export interface FrozenFile {
  path: string;
  reason: string;
  depth: number;
}

export interface BlastRadius {
  targetPath: string;
  targetKind: 'file' | 'package';
  packageName?: string;
  ecosystem?: Ecosystem;
  directImporters: string[];
  transitiveImporters: string[];
  directDeps: string[];
  transitiveDeps: string[];
  sharedLiteralFiles: string[];
  surgicalTargets: SurgicalTarget[];
  frozenWhitelist: FrozenFile[];
  metrics: {
    affectedFiles: number;
    affectedLoc: number;
    crossLayerEdges: number;
    externalContracts: number;
    cycleMembers: number;
    fanIn: number;
    fanOut: number;
  };
  score: number;
  narrative: string[];
}

export interface LanguageParserAdapter {
  id: string;
  label: string;
  extensions: string[];
  supports(file: SourceFile): boolean;
  parse(file: SourceFile): ParsedFile;
}

export type PackageRiskLevel = 'ok' | 'warning' | 'blocker' | 'unknown';

export type VulnerabilitySeverity = 'CRITICAL' | 'HIGH' | 'MODERATE' | 'LOW' | 'UNKNOWN';

export interface VulnerabilityRecord {
  id: string;
  summary: string;
  severity: VulnerabilitySeverity;
  url?: string;
  fixed?: string;
  aliases?: string[];
}

export interface PackageQuery {
  name: string;
  ecosystem: Ecosystem;
  version?: string;
}

export interface PackageEvidencePatch {
  found?: boolean;
  latestVersion?: string;
  resolvedVersion?: string;
  deprecated?: string;
  vulnerabilities?: VulnerabilityRecord[];
  licenses?: string[];
  scorecard?: number;
  createdAt?: string;
  latestPublishedAt?: string;
  sources?: string[];
  error?: string;
}

export interface PackageEvidence {
  packageName: string;
  ecosystem: Ecosystem;
  requestedVersion?: string;
  found: boolean;
  latestVersion?: string;
  resolvedVersion?: string;
  safeVersion?: string;
  deprecated?: string;
  vulnerabilities: VulnerabilityRecord[];
  licenses: string[];
  scorecard?: number;
  createdAt?: string;
  latestPublishedAt?: string;
  ageDays?: number;
  closestPopular?: string;
  distance?: number;
  risk: PackageRiskLevel;
  reasons: string[];
  sources: string[];
  fetchedAt: string;
  degraded?: boolean;
  error?: string;
}

export interface SupplyChainProvider {
  id: string;
  label: string;
  requiresNetwork: boolean;
  supports(query: PackageQuery): boolean;
  lookupBatch?(queries: PackageQuery[]): Promise<Map<string, PackageEvidencePatch>>;
  lookupPackage(query: PackageQuery): Promise<PackageEvidencePatch>;
}

export interface SupplyScanResult {
  evidence: Record<string, PackageEvidence>;
  degraded: boolean;
  cached: number;
  network: number;
  errors: string[];
  scannedAt: string;
}

export interface DeepAuditSlice {
  project: {
    label: string;
    fileCount: number;
    loc: number;
    layers: Record<LayerId, number>;
    cycles: number;
    cycleFiles: number;
    findings: { severity: Severity; category: FindingCategory; ruleId: string; count: number }[];
  };
  nodes: { path: string; layer: LayerId; loc: number; reason: string; exports: string[]; packages: string[] }[];
  entries: { path: string; reason: string; content: string }[];
  snippets: { path: string; lineStart: number; lineEnd: number; reason: string; content: string }[];
  externalCalls: { path: string; line: number; callee: string }[];
  riskFindings: { file: string; line: number; ruleId: string; severity: Severity; title: string; detail: string }[];
  fingerprint: string;
  sourceChars: number;
  charCount: number;
  estimatedTokens: number;
}

export interface DeepAuditNodeNote {
  file: string;
  role: string;
}

export interface DeepAuditFindingNote {
  file: string;
  line: number;
  cwe: string;
  severity: Severity;
  title: string;
  explanation: string;
  fix: string;
  confidence: 'high' | 'medium';
}

export interface DeepAuditResponse {
  summary: string;
  nodes: DeepAuditNodeNote[];
  findings: DeepAuditFindingNote[];
  contractHints: string[];
  skillMarkdown: string;
}

export interface DeepAuditAvailability {
  enabled: boolean;
  model?: string;
}

export interface DeepAuditRequest {
  projectFingerprint: string;
  slice: DeepAuditSlice;
}

export interface DeepAuditProvider {
  id: string;
  label: string;
  requiresNetwork: boolean;
  available(): Promise<boolean>;
  audit(request: DeepAuditRequest, signal?: AbortSignal): Promise<DeepAuditResponse>;
}

export interface SemanticAuditBundle {
  model?: string;
  nodeRoles: Record<string, string>;
  contractHints: string[];
  skillMarkdown: string;
  generatedAt: string;
}

export interface ContractCompileInput {
  projectLabel: string;
  sourceKind: SourceKind;
  generatedAt: string;
  findings: Finding[];
  files: SourceFile[];
  graph: ArchitectureGraph;
  semantic?: SemanticAuditBundle;
}

export interface CompiledArtifact {
  path: string;
  content: string;
}

export interface CompiledContract {
  targetId: string;
  label: string;
  contractId: string;
  artifacts: CompiledArtifact[];
  specPath: string;
  rulesPath: string;
  skillPath?: string;
  summary: {
    findings: number;
    targets: number;
    frozen: number;
    score: number;
  };
}

export interface ContractTargetCompiler {
  id: string;
  label: string;
  compile(input: ContractCompileInput): CompiledContract;
}

export interface RulePackSpec {
  format: 'vibelens.rulepack/1';
  name: string;
  rules: {
    id: string;
    title: string;
    category: FindingCategory;
    cwe: string;
    severity: Severity;
    description: string;
    suggestion: string;
    fileExtensions: string[];
    pattern: string;
    flags?: string;
  }[];
}

/* ---------- 上线健康快照 / 复检 / 护照 ---------- */

export type HealthDimension = 'security' | 'supply' | 'deploy' | 'architecture' | 'visual';

export interface ParseCoverage {
  unavailable: string[];
  recovered: string[];
  textOnly: number;
}

export interface HealthSnapshot {
  parseCoverage?: ParseCoverage;
  key: string;
  /** 新历史的稳定项目索引；旧快照允许缺省。 */
  projectId?: string;
  /** 已知旧 revision，用于历史别名回读。 */
  historyAliases?: string[];
  /** 以下明细在新快照中记录；旧快照缺省表示未记录。 */
  filePaths?: string[];
  edgeIds?: string[];
  findingIds?: string[];
  findingSeverities?: Record<string, Severity>;
  findingFingerprints?: string[];
  layerFiles?: Record<LayerId, number>;
  label: string;
  capturedAt: string;
  readiness: number;
  dimensions: Record<HealthDimension, number>;
  blockers: number;
  warnings: number;
  missing: number;
  findings: number;
  files: number;
  loc: number;
  cycles: number;
  unresolved: number;
  packages: number;
  riskyPackages: string[];
  supplyBlockers: number;
  supplyDegraded: boolean;
  preset: string;
}

export interface HealthDiff {
  previous: HealthSnapshot;
  current: HealthSnapshot;
  readinessDelta: number;
  clearedBlockers: number;
  newBlockers: number;
  clearedWarnings: number;
  removedPackages: string[];
  addedPackages: string[];
  addedFiles: string[];
  removedFiles: string[];
  addedEdges: string[];
  removedEdges: string[];
  resolvedFindingIds: string[];
  newFindingIds: string[];
  severityChanges?: { id: string; before: Severity; after: Severity }[];
  detailAvailable: boolean;
  improved: boolean;
}

export type HealthVerdict = 'pass' | 'conditional' | 'revise' | 'block' | 'incomplete';

export interface PassportAxis {
  id: HealthDimension;
  label: string;
  value: number;
}

export interface HealthPassport {
  parseCoverage?: ParseCoverage;
  label: string;
  fingerprint: string;
  generatedAt: string;
  readiness: number;
  verdict: HealthVerdict;
  verdictLabel: string;
  sealLabel: string;
  axes: PassportAxis[];
  blockers: number;
  warnings: number;
  files: number;
  loc: number;
  packages: number;
  packageRisks: number;
  cycles: number;
  headline: string;
  resolutions: string[];
}

export type RulePresetId = 'full' | 'deploy-ready' | 'security';

export interface RulePresetSpec {
  id: RulePresetId;
  label: string;
  caption: string;
}

export type RepairVerificationStatus = 'pass' | 'fail' | 'inconclusive';

export interface RepairVerification {
  status: RepairVerificationStatus;
  resolvedIds: string[];
  pendingEvidenceIds?: string[];
  remainingIds: string[];
  ambiguousIds: string[];
  moved: { beforeId: string; afterId: string }[];
  newFindingIds: string[];
  frozenChanges: { path: string; reason: string }[];
  reasons: string[];
}

export interface RepairSession {
  version: 1;
  projectId: string;
  contract: CompiledContract;
  generatedAt: string;
  updatedAt: string;
  baseline: HealthSnapshot;
  baselineFindings: Finding[];
  /** Immutable file boundary of a compiled session. Older sessions can read their Guard. */
  scope?: { targets: SurgicalTarget[]; frozen: FrozenFile[] };
  /** Other scanned files outside the allowlist, protected by the Guard's default write restriction. */
  otherReadOnly?: { path: string; hash: string }[];
  frozen: { path: string; hash: string }[];
  historyAliases: string[];
  verification: RepairVerification | null;
}

