# 码镜 VibeLens — 核心数据契约与冲击波算法规范

版本：0.1.0 · 适用产物：纯静态 Web App + PWA（Vite + React + TypeScript strict + Zustand）

本文件先于业务代码落盘。任何实现偏离本规范时，先修订本文件，再改代码。

---

## 1. 唯一因果闭环

全站只有一个主链，所有模块必须挂在这条链上，不允许出现孤立小工具：

```
端侧真实 AST 依赖真相
  → 缺陷锚定到文件 / 行号 / CWE
  → 点击缺陷或节点实时计算变更冲击波（Blast Radius）
  → 自动划分手术靶点 + 冻结白名单
  → 确定性编译 TRAE SOLO 修复契约
```

四条不可破坏的约束：

1. **端侧优先**：目录 / ZIP 解析、AST、规则扫描、冲击波、契约编译全部在浏览器内完成，源码不上传。
2. **Layer 0 零费用**：零 API Key、零付费服务、断网 100% 可完成主闭环。网络能力只作为用户显式触发的可选增强。
3. **确定性**：同一份源码在同一版本下，文件顺序、图节点顺序、缺陷顺序、冲击波数值、契约文本必须逐字节一致。
4. **可溯源**：每个缺陷都带文件、行号、规则编号、CWE；每条冲击波结论都带算法依据；契约中禁止写入无法解释的结论。

## 2. 分层架构

```
┌──────────────────────────────────────────────────────────────┐
│ UI 层（React 组件 / 画布 / 抽屉）                              │
│  只消费 store 与 core 的纯函数结果，不直接解析源码              │
├──────────────────────────────────────────────────────────────┤
│ 应用编排层（Zustand store / analyze.ts）                       │
│  接入 → 解析 → 建图 → 审计 → 选择 → 冲击波 → 契约             │
├──────────────────────────────────────────────────────────────┤
│ 核心引擎层（core/，纯 TypeScript，可被 Node 脚本直接调用）      │
│  parsers · graph · audit · compiler · ingest · providers       │
├──────────────────────────────────────────────────────────────┤
│ 插件接口层（五类 Adapter / Registry / Provider / Compiler）     │
└──────────────────────────────────────────────────────────────┘
```

核心引擎不得 import React、Zustand、任何 DOM API（`atob`、`TextEncoder` 等 Web/Node 双端标准 API 除外）。解析器运行在 Web Worker；规则引擎与建图在主线程同步执行，输入规模上限见 §11。

## 3. 核心数据契约

以下为唯一事实来源，落盘于 `src/core/types.ts`。

### 3.1 源码与解析

```ts
type FileLanguage = 'js' | 'ts' | 'jsx' | 'tsx' | 'css' | 'html' | 'json' | 'markdown' | 'rules' | 'sql' | 'other';

interface SourceFile {
  path: string;      // 统一 POSIX 分隔符，无前导 ./
  content: string;
  bytes: number;
  language: FileLanguage;
}

interface ImportRef {
  specifier: string;
  line: number;
  kind: 'static' | 'dynamic' | 'require' | 'reexport';
  symbols: ImportedSymbol[];
}

interface ImportedSymbol {
  name: string;   // 'default' | '*' | 原名
  alias: string;
  kind: 'named' | 'default' | 'namespace' | 'side-effect';
}

interface ExportRef {
  name: string;   // 'default' | '*' | 原名
  kind: 'named' | 'default' | 'reexport' | 'all';
  line: number;
  source?: string;
}

interface DomSink {
  kind: 'innerHTML' | 'outerHTML' | 'insertAdjacentHTML' | 'document.write'
      | 'dangerouslySetInnerHTML' | 'eval' | 'new-function' | 'postMessage-wildcard' | 'javascript-url';
  line: number;
  snippet: string;
}

interface ParsedFile {
  path: string;
  language: FileLanguage;
  loc: number;
  imports: ImportRef[];
  exports: ExportRef[];
  calls: { callee: string; line: number }[];
  domSinks: DomSink[];
  jsxTexts: { text: string; line: number }[];
  jsxElements: { name: string; line: number; attributes: { name: string; value: string | null; line: number }[] }[];
  functions: { name: string; line: number; shape: 'empty' | 'console-only' | 'return-null' | 'throw-not-implemented' }[];
  comments: { text: string; line: number }[];
  css?: { property: string; value: string; selector: string; line: number }[];
  hasJsx: boolean;
  parseError?: string;
}
```

### 3.2 架构图

```ts
type LayerId = 'ui' | 'logic' | 'data' | 'external';

interface ArchitectureNode {
  id: string;              // 'file:<path>' | 'pkg:<name>'
  path: string;            // 文件节点为真实路径，包节点为包名
  kind: 'file' | 'package';
  layer: LayerId;
  layerReason: string;
  loc: number;
  fanIn: number;
  fanOut: number;
  hasJsx: boolean;
}

interface ArchitectureEdge {
  id: string;
  from: string;
  to: string;
  kind: 'import' | 'reexport' | 'style' | 'asset' | 'package';
  symbols: string[];
  line: number;
}

interface ArchitectureGraph {
  nodes: ArchitectureNode[];
  edges: ArchitectureEdge[];
  cycles: string[][];      // 每个元素为 SCC 内文件路径，按路径排序
  layerStats: Record<LayerId, { files: number; loc: number; edges: number }>;
  entryPaths: string[];
  unresolved: { from: string; specifier: string; line: number }[];
}
```

### 3.3 缺陷

```ts
type Severity = 'blocker' | 'warning' | 'missing';
type FindingCategory = 'secret' | 'permission' | 'xss' | 'deploy' | 'hollow' | 'visual';

interface Finding {
  id: string;              // `${ruleId}:${file}:${line}:${ordinal}`
  ruleId: string;
  category: FindingCategory;
  cwe: string;             // 如 CWE-798；视觉类固定 CWE-1059（见 §7）
  severity: Severity;
  confidence: 'high' | 'medium';
  title: string;
  detail: string;
  file: string;
  line: number;
  column: number;
  excerpt: string;         // 密钥类必须脱敏
  suggestion: string;
  scope: {
    kind: 'file' | 'symbol' | 'config' | 'literal';
    symbols?: string[];
    literal?: string;      // 仅内存内传播用，永不出现在 UI / 契约
    relatedFiles?: string[];
  };
}
```

### 3.4 冲击波

```ts
interface SurgicalTarget {
  path: string;
  reason: string;
  findingIds: string[];
}

interface FrozenFile {
  path: string;
  reason: string;
  depth: number;
}

interface BlastRadius {
  targetPath: string;
  targetKind: 'file' | 'package';
  packageName?: string;
  ecosystem?: 'npm' | 'PyPI';
  directImporters: string[];
  transitiveImporters: string[];
  directDeps: string[];
  transitiveDeps: string[];
  sharedLiteralFiles: string[];
  surgicalTargets: SurgicalTarget[];
  frozenWhitelist: FrozenFile[];
  metrics: {
    affectedFiles: number;     // 不含靶点
    affectedLoc: number;       // 靶点 + 全部受影响文件
    crossLayerEdges: number;
    externalContracts: number;
    cycleMembers: number;
    fanIn: number;
    fanOut: number;
  };
  score: number;               // 0–100
  narrative: string[];
}
```

## 4. 路径解析与图层判定

### 4.1 模块解析

输入：importer 路径、specifier、全部文件路径集合。顺序：

1. 去掉 `?raw` / `?url` / `#hash`。
2. `http(s):`、`//`、`data:` → 外部，不建文件边。
3. 相对路径：`path.dirname(importer) + specifier`，归一化 `..` / `.`。
4. 别名：`@/x`、`~/x`、`src/x` → 依次尝试 `src/x`。
5. 绝对静态路径：`/x` → `x`。
6. 候选补全：原路径 → `.ts` `.tsx` `.js` `.jsx` `.mjs` `.cjs` `.css` `.json` → `/index.*`。
7. 仍为裸包名：拆出包名（支持 scope）→ 生成 `pkg:<name>` 节点；Node 内置模块同样记为包节点，并在缺陷中由 DEP-005 阻断。
8. 相对路径解析失败：记入 `graph.unresolved`，不生成幽灵节点。

### 4.2 图层判定（按顺序命中即停）

1. `index.html`、样式文件、入口文件（`src/main.*` / `src/index.*`）→ `ui`。
2. 路径段含 `api|integrations|clients|sdk|external|gateway|proxy` → `external`。
3. 路径段含 `data|db|database|storage|store|state|models|schema|repository|repositories` → `data`。
4. 路径段含 `components|pages|app|views|layouts|ui|screens|widgets` 或文件含 JSX → `ui`。
5. 文件位于 `lib|services|hooks|utils|core|domain`，且 import 外部 SDK（supabase / firebase / axios / stripe / openai / socket.io 等）或调用 `fetch(` → `external`。
6. 内容出现 `localStorage|sessionStorage|indexedDB|WebSocket|createClient(` → `data`。
7. 其余 → `logic`。

每个节点必须携带 `layerReason`（人类可读、可审计），画布 tooltip 与冲击波面板可查看。

## 5. 冲击波算法

对目标文件 `T` 与可选缺陷 `F`（`F.file === T`）：

1. **反向 BFS**：沿 `importer → imported` 的反向边，最大深度 8。深度 1 为 `directImporters`，深度 ≥2 为 `transitiveImporters`。
2. **正向 BFS**：沿 import 方向，最大深度 3。深度 1 为 `directDeps`，深度 2–3 为 `transitiveDeps`。
3. **同源字面量传播**：若 `F.scope.kind === 'literal'` 且 literal 长度 ≥ 12，扫描全部源码，收集包含该字面量的其他文件 → `sharedLiteralFiles`。
4. **手术靶点集合**：
   - `T` 本身，理由「缺陷定位文件」；
   - `sharedLiteralFiles`，理由「同源字面量副本」；
   - 若 `F.scope.kind === 'symbol'`：深度 1 的 importer 中，其 import symbols 与 `F.scope.symbols` 有交集者，理由「导出符号契约同步」；
   - `F.scope.kind === 'config'` 时的 `relatedFiles`，理由「关联配置同步」。
5. **冻结白名单** = 影响集合 − 手术靶点，影响集合包含：
   - 所有反向 BFS 文件（直接 + 传递）；
   - 所有正向 BFS 文件；
   - 入口文件；
   - 构建配置（`package.json`、`tsconfig*.json`、`vite.config.*`、`index.html`）；
   每项带理由与深度。冻结清单中的文件一律禁止修改。
6. **指标**：
   - `affectedFiles` = 反向 + 正向 + 同源字面量文件去重后，去掉靶点；
   - `affectedLoc` = 上述集合 + 靶点的 LOC 之和；
   - `crossLayerEdges` = 影响集合内部跨层边数；
   - `externalContracts` = 影响集合文件中引用的外部包节点去重数；
   - `cycleMembers` = 影响集合与图 SCC 的交集文件数；
   - `fanIn / fanOut` = 目标的直接入 / 出文件边数。
7. **冲击指数**（0–100，整数，确定性）：

```
score = min(100,
    min(30, affectedFiles * 3)
  + min(25, floor(affectedLoc / 200))
  + min(20, crossLayerEdges * 4)
  + min(15, max(0, fanIn - 1) * 3)
  + (cycleMembers > 0 ? 10 : 0)
)
```

8. **叙事**：由上述数值直接生成中文句子，不调用任何模型；每句必须能对应到一个计算项。

### 5.1 SCC 与环内文件口径

- `graph.cycles` 是 Tarjan **强连通分量**列表，不是基本环枚举；一个 3 文件 SCC 只产生 1 个分量。
- `graph.cycleComponentCount = cycles.length`；`graph.cycleFileCount = new Set(cycles.flat()).size`。
- 冲击波中的 `cycleMembers` 是影响集合与该唯一文件集合的交集，必须使用 Set 去重。
- 状态栏显示 `SCC n · mF`，禁止把分量数 + 文件数相加成一个“环数”。
- 单元测试必须覆盖：三节点环只算 1 个 SCC、3 个唯一文件；自环只算 1 个文件。

### 5.2 外部包级冲击波

点击外部包节点或供应链 Finding（`scope.kind = 'package'`）时：

1. `directImporters` = 所有指向 `pkg:<name>` 的 import 边来源文件；
2. `transitiveImporters` = 从直接 importer 沿反向边扩展的传递下游；
3. **升级模式**：手术靶点 = 声明该包的 manifest；直接 importer 与下游全部冻结；
4. **移除模式**（幽灵包 / Slopsquat）：手术靶点 = manifest + 直接 importer；下游冻结；
5. `externalContracts = 1`，`fanIn = 直接 importer 数`，其余指标与文件冲击波同一公式；
6. Finding 的 `origin='supply'` 会携带包名、版本、安全版本、许可证与漏洞摘要，契约 §3.1 自动写入安全版本或移除指令。

## 6. 规则注册中心

```ts
interface AuditRule {
  id: string;
  title: string;
  category: FindingCategory;
  cwe: string;
  severity: Severity;
  confidence: 'high' | 'medium';
  description: string;
  filePatterns: RegExp[];
  run(ctx: { file: SourceFile; parsed: ParsedFile | null; facts: ProjectFacts }): RuleHit[];
}
```

- 规则只能读取输入，不得修改文件、不得联网、不得读全局状态。
- 同一 `(ruleId, file, line)` 只保留一条，`id` 序号按文件路径、行号、规则 ID 排序后分配。
- 规则包：`vibelens.rulepack/1`，只允许声明式正则规则（扩展名白名单 + pattern + flags + 元数据），导入前做长度与语法校验，上限 50 条。
- 聚合策略：视觉类与 TODO / mock 类规则按文件聚合为一条，`line` 取首次命中行，明细中列出全部行号。

## 7. 规则分类与 CWE 映射

| 类别 | 规则示例 | CWE |
|---|---|---|
| secret | 第三方凭证、通用高熵赋值、service_role JWT、开放安全规则、开放 RLS | CWE-798 / CWE-284 |
| permission | localStorage 角色门禁、CORS 通配 | CWE-602 / CWE-942 |
| xss | innerHTML、dangerouslySetInnerHTML、eval、postMessage `*`、tabnabbing、localStorage token | CWE-79 / CWE-95 / CWE-346 / CWE-1022 / CWE-922 |
| deploy | 绝对 base、绝对资源路径、BrowserRouter 无 basename、`process.env`、Node 内置模块、localhost | CWE-706 / CWE-248 |
| hollow | TODO 未完成、throw Not implemented、mock 数据、占位文案、空事件处理器 | CWE-710 |
| visual | AI 紫蓝调色板、营销渐变、毛玻璃、超大圆角、重阴影、Emoji、营销口号 | CWE-1059（工程债归类，不冒充安全漏洞） |

CWE-1059 仅用于视觉/设计约束缺失的归类，契约中必须同时给出视觉规则语义，禁止把它描述为可被利用的安全漏洞。

## 8. 五类插件接口

```ts
interface LanguageParserAdapter {
  id: string;
  label: string;
  extensions: string[];
  supports(file: SourceFile): boolean;
  parse(file: SourceFile): ParsedFile;
}

interface SupplyChainProvider {
  id: string;
  label: string;
  requiresNetwork: boolean;
  supports(query: PackageQuery): boolean;
  lookupBatch?(queries: PackageQuery[]): Promise<Map<string, PackageEvidencePatch>>;
  lookupPackage(query: PackageQuery): Promise<PackageEvidencePatch>;
}

interface DeepAuditProvider {
  id: string;
  label: string;
  requiresNetwork: boolean;
  available(): Promise<boolean>;
  audit(request: { projectFingerprint: string; slice: DeepAuditSlice }, signal?: AbortSignal): Promise<DeepAuditResponse>;
}

interface ContractTargetCompiler {
  id: string;
  label: string;
  compile(input: ContractCompileInput): CompiledContract;
}
```

`AuditRuleRegistry` 为注册中心（`register / get / list`），其余四类通过同名注册表挂载。UI 只能通过注册表能力列表渲染，不硬编码具体实现。

扩展位：

- 解析器：首轮 JS / TS / JSX / TSX（Babel Parser）、HTML、CSS；`web-tree-sitter` WASM 适配器只需实现接口并注册。
- 供应链：Google OSV.dev、Google deps.dev v3、npm Registry 适配器，免 Key、用户显式触发、失败降级；OSV 批量定位后按 ID 拉取详情。
- 深诊：`ProxyDeepAuditProvider` + `NullDeepAuditProvider`；前端禁止写死任何 API Key，接入必须经服务端或边缘代理。
- 契约目标：默认 TRAE SOLO；其他 IDE 通过新增 compiler 注册。

## 9. TRAE 契约产物

编译器接收：项目标签、源码类型、生成时间、勾选缺陷、完整源码、架构图、可选语义深诊包。内部按 §5 聚合每个缺陷的冲击波，得到并集。

输出：

```
.trae/specs/vibe-fix-spec.md
.trae/rules/vibe-guard.md
.trae/skills/vibe-project-skill.md   // 仅在存在语义深诊 SKILL 时生成
```

`vibe-fix-spec.md` 必含：

1. 执行边界与硬约束（只改靶点、冻结白名单）；
2. 手术靶点表（文件 / 行号 / 规则 / 动作）；
3. 冻结白名单表（文件 / 理由）；
4. 供应链修复指令（包 / 请求版本 / 解析版本 / 安全版本 / 许可证 / 漏洞数）；
5. 缺陷证据（脱敏摘录 + CWE + 来源徽章：AST 规则 / 供应链雷达 / AI 语义深诊）；
6. 语义深诊结论与契约提示（若存在）；
7. 修复顺序（靶点优先，其后按依赖深度升序）；
8. 验收标准（构建、零新增运行时依赖、冻结文件哈希不变、静态规则复扫、供应链复扫、语义复扫）；
9. 回滚协议。

`vibe-guard.md` 必含：禁止改动的 glob、禁止出现的高危写法、供应链与语义约束、项目视觉与工程约束、交付前检查清单。

所有文件均由纯函数生成，契约 ID = FNV-1a(排序后的缺陷 ID + 靶点路径 + 文件内容哈希 + 语义提示)，禁止模型参与契约排版。

## 10. 接入与文件边界

- 文件夹拖拽 / `<input webkitdirectory>` / ZIP（fflate）/ 公开 GitHub（tree + raw.githubusercontent，失败时回退 GitHub Blobs API）。
- 上限：400 文件、单文件 320 KB、总量 12 MB、ZIP 24 MB；超出部分明确提示。
- 忽略：`node_modules`、`.git`、`dist`、`build`、`.next`、`coverage`、`vendor`、锁文件、`*.min.js`、`*.map`、测试 / 基准文件与夹具目录、二进制文件。
- 允许：js / jsx / ts / tsx / mjs / cjs / css / scss / html / htm / json / rules / sql / txt / toml / `.env*`。
- 统一剥离压缩包或文件夹的共同根目录，路径分隔符统一为 `/`。
- 支持 `?sample=<id>&file=<path>&tab=<defects|blast|contract>` 深链，仅用于复现内置样本视图，不携带任何分析结果。

## 11. 性能与确定性约束

- AST 解析只在 Web Worker 中执行；主线程不得 import Babel Parser。
- 解析进度按每 25 个文件上报一次；单文件解析失败不阻断整批，错误进入 `parseErrors`。
- 建图与审计同步执行，目标上限 400 文件；超过上限直接拒绝接入，而不是静默降级。
- 所有集合在输出前排序：节点按 `layer 顺序 → path`，边按 `from → to → line`，缺陷按 `severity 权重 → file → line → ruleId`。
- 禁止 `Math.random()`、`Date.now()` 参与排序或 ID；真实生成时间仅用于会话元数据。
- 契约中的文件顺序按路径排序，保证逐字节可复现（时间戳除外）。

## 12. 验收基线

1. 三个内置样本必须由真实 AST 解析，无硬编码缺陷结果；`npm run audit:samples` 输出真实数值。
2. 每个样本至少覆盖 2 个缺陷类别，且存在可点击的「缺陷 → 冲击波 → 契约」全链路。
3. `npm run build` 零错误；无 TypeScript `any` 滥用；无 API Key；无外链字体。
4. 1440×900 与 1280×720 下无布局裁切、无页面级双重滚动。
5. Layer 0 在断网状态下可完整运行；网络仅用于用户显式发起的 GitHub 接入与供应链核验。

## 13. 供应链与 AI 幻觉包雷达

### 13.1 清单与包节点

- 解析 `package.json`（dependencies / devDependencies / peerDependencies / optionalDependencies）、`requirements.txt`、`pyproject.toml` 的 `[project].dependencies`。
- `DependencyRef { name, ecosystem: 'npm' | 'PyPI', version, manifestPath, line, section }`，按 ecosystem + name 去重。
- 声明依赖即使未被 import，也生成 `pkg:<name>` 外部节点；`ArchitectureNode.packageInfo` 保存生态、请求版本、清单路径、行号和 declared 标记。
- 包节点点击走 §5.2 包级冲击波；包风险用风险印章/描边表达，不单独开面板。

### 13.2 三源查询

| 源 | 用途 | 关键实现 |
|---|---|---|
| Google OSV.dev | `/v1/querybatch` 批量定位，再按 ID 拉详情 | 解析 GHSA/CVE、CVSS v3 严重度、`fixed` 最小安全版本 |
| Google deps.dev v3 | npm / PyPI 存在性、版本历史、SPDX 许可证、OpenSSF Scorecard | npm 走 `/systems/npm`，PyPI 走 `/systems/pypi`；项目 Scorecard 走 `/v3/projects/{id}` |
| npm Registry | npm 存在性、最新版、许可证、注册时间 | `/latest` 小响应；仅对疑似仿冒包补查全量 `time.created`，避免大包超时 |

- 幻觉包：npm / PyPI 注册表明确 404 → `found=false`，`SUP-001`，CWE-829。
- Slopsquatting：Levenshtein 距离 ≤2 或注册 <30 天 → `SUP-003`；与热门包距离 ≤2 且注册 <30 天升级为阻断。
- 已知漏洞：OSV 详情，最高 CRITICAL/HIGH → 阻断，MODERATE/LOW → 警示；`SUP-002`，CWE-1395。
- 许可证：GPL / AGPL（不含 LGPL）→ 阻断，`SUP-004`，CWE-1059 合规映射。
- Scorecard <5 → 警示，`SUP-005`，CWE-1357。
- 供应链 Finding：`origin='supply'`、`category='dependency'`、`scope.kind='package'`，带 `supply` 证据快照。

### 13.3 并发、缓存与降级

- 全局并发池上限 6；单请求超时 8s；OSV 批量先执行，再执行 deps.dev / npm 单包查询。
- IndexedDB 数据库 `vibelens-supply`，TTL 24h；不可用时回退内存 Map。
- 全链路失败时使用本地精选兜底（axios 0.21.1、lodash 4.17.20、requests 2.19.0 等），仅标记 `degraded`，绝不弹错误横幅。
- 状态只体现在：状态栏 `SUPPLY READY / OFFLINE / SCANNING`、包节点风险描边、缺陷来源徽章。

## 14. 付费大模型语义深诊

### 14.1 AST 预切片

- 语义深诊手动开启时，端侧根据 Worker 分析结果构造元数据摘要。内容包括项目名、路径、层级、行数、入出度、有限调用类型及静态规则位置。
- 端侧摘要目标预算为 16000 字符（估算 4000 tokens），同源代理另行限制请求体积。
- 入口代码、摘录、原始标识符、字面量以及规则的自由文本详情均留在本机。代理拒绝带入口代码或风险片段的旧格式请求。
- 切片指纹 = FNV-1a(项目标签 + 文件内容哈希 + 静态规则计数)，用于代理缓存与契约 ID。

### 14.2 代理契约

```
GET  /api/deep-audit
→ 200 { enabled: boolean, model?: string }

POST /api/deep-audit
Body { projectFingerprint: string, slice: DeepAuditSlice }
→ 200 { ok: true, result: DeepAuditResponse, cached: boolean, model: string }
→ 400/413/429/501/502/504 { ok: false, code, message }
```

- 环境变量：`DEEP_AUDIT_BASE_URL`、`DEEP_AUDIT_API_KEY`、`DEEP_AUDIT_MODEL`、`DEEP_AUDIT_TIMEOUT_MS`。
- Key 只在服务端读取；前端、静态产物、错误响应与日志均不得出现 Key。
- 请求体上限 192 KB；单 IP 每分钟 6 次；同一指纹缓存 6 小时；上游超时默认 45s；无 Key 返回 `enabled:false`。
- 适配器：`api/deep-audit.ts`（Vercel Edge）、`functions/api/deep-audit.ts`（EdgeOne Pages Functions）、Vite 开发中间件；三者共用 `server/deepAuditHandler.ts`。
- 上游使用 OpenAI 兼容 `/chat/completions`，强制 JSON；返回结构由前后端共用 `parseDeepAuditResponse` 收敛。

### 14.3 结果与主链路

```ts
interface DeepAuditResponse {
  summary: string;
  nodes: { file: string; role: string }[];       // 文件职责人话注释
  findings: {
    file: string; line: number; cwe: string;
    severity: 'blocker' | 'warning' | 'missing';
    title: string; explanation: string; fix: string;
    confidence: 'high' | 'medium';
  }[];
  contractHints: string[];
  skillMarkdown: string;
}
```

- 未知文件、越界行号、非法 CWE、超长文本一律丢弃；findings 上限 10。
- 语义 Finding：`origin='semantic'`、`category='logic'`、`ruleId='AI-SEM-xx'`，进入同一缺陷列表，支持冲击波与勾选契约。
- 节点注释只挂在四层图节点 tooltip / 选中文件底部，不做聊天框。
- 契约编译时，`semantic.contractHints` 进入 spec，`skillMarkdown` 生成 `.trae/skills/vibe-project-skill.md`。
- 无代理、限流、超时或断网：`semanticStatus` 回退，状态栏保持 `MODE L0`，Layer 0 全功能不受影响。

## 15. 第二轮验证基线

```bash
npm run test
npm run audit:samples
npm run build
```

- 单元测试覆盖：SCC 去重、Levenshtein 幻觉包、OSV / deps.dev 归一化、AST 切片预算与脱敏、代理 501/413/429/504 与项目指纹缓存、供应链契约与 SKILL ZIP。
- 浏览器实测：真实 OSV/deps.dev/npm 查询；点击风险包触发冲击波；无代理时语义深诊静默降级；契约 ZIP 含 spec / guard / SKILL。

## 16. 第三轮契约：复检、护照、规则包与视觉聚焦

### 16.1 健康快照与复检 Diff

```ts
interface HealthSnapshot {
  key: string;                    // h-${fnv1a(sortedPaths)}
  label: string;
  capturedAt: string;             // ISO，仅用于元信息
  readiness: number;              // 0–100
  dimensions: Record<HealthDimension, number>;  // 五维固定顺序
  blockers: number; warnings: number; missing: number;
  findings: number;
  files: number; loc: number;
  cycles: number; unresolved: number;
  packages: number;
  riskyPackages: string[];        // 风险依赖名单，升序
  supplyBlockers: number;
  supplyDegraded: boolean;
  preset: string;
}

interface HealthDiff {
  previous: HealthSnapshot;
  current: HealthSnapshot;
  readinessDelta: number;
  clearedBlockers: number;
  newBlockers: number;
  clearedWarnings: number;
  removedPackages: string[];
  addedPackages: string[];
  improved: boolean;
}
```

- 扫描完成（含供应链无依赖早退分支）后调用 `captureHealth()`；快照写入 IndexedDB `vibelens-health` / `snapshots`，同一项目仅保留最新一份。
- 基线读取顺序：先 `readHealthSnapshot(key)`，再 `writeHealthSnapshot(current)`；同会话同 key 复用内存基线，避免把刚写入的快照当基线。
- 切换规则集只重跑静态规则，`captureHealth({ compare: false })` 更新当前快照但不产生 Diff，防止预设切换被误报为“修复”。
- Diff 仅在 `improved === true` 时以顶部提示条呈现；用户可关闭，新增接入或切换样本后重置。

### 16.2 五维就绪分

- 维度与权重：`security 0.3 / supply 0.2 / deploy 0.22 / architecture 0.14 / visual 0.14`。
- 扣分：安全、供应链、部署 18 / 6 / 2；视觉 14 / 6 / 2。架构：`100 - min(40, cycleComponentCount*12) - min(24, unresolved*4) - (nodeCount>4 && edges/nodes<0.7 ? 6 : 0)`。
- 供应链请求失败（降级）额外 -15；无依赖时 supply = 100。
- 阻断门槛：安全 / 部署存在 blocker → `min(readiness, 64)`；否则风险包存在 → `min(readiness, 74)`。
- 放行结论：有 blocker 时 ≥70 有条件放行、≥50 需整改、否则阻断；无 blocker 时 ≥85 放行、≥70 有条件放行、≥50 需整改、否则阻断。

### 16.3 上线健康护照与蓝图导出

- 护照为纯字符串 SVG（880×560）：大号等宽就绪分、五轴雷达、`-8°` 放行印章、底部文件 / 行数 / 依赖 / 阻断 / 环路口径与指纹。
- Markdown 摘要由 `renderPassportMarkdown` 生成，可直接贴入 README。
- PNG 由浏览器 `Image → canvas → toBlob` 以 2 倍尺寸栅格化，底色 `#FAF9F5`；前端不得使用 `innerHTML` 预览 SVG，统一 `data:` URL + `<img>`。
- 架构蓝图 `renderBlueprintSvg` 为纯 SVG：四列分层、微点阵、包节点虚线、底部图例；支持下载 SVG 与 2x PNG，不包含任何交互控件。

### 16.4 规则预设与自定义规则包

- 预设：`full` 全栈默认、`deploy-ready` 交卷 10 秒核验、`security` 仅安全。预设按规则 ID 白名单运行，`resolvePresetRuleIds` 输出升序 ID。
- `deploy-ready` = `deploy` + `secret` 类别 + `VIEWPORT-001 / MOBILE-001 / ASSET-001 / ASSET-002 / A11Y-001`。
- 规则包格式 `vibelens.rulepack/1`，单包最多 50 条，声明式正则 + 扩展名白名单，不执行任意代码；导入成功后可原样导出。
- 静态资源预算 `ASSET_BUDGET_BYTES = 8 MB`：接入层单项目上限 12 MB，8 MB 预算可在范围内生效；构建产物超过 20 MB 时静态资源总量必然触发预警。
- 规则清单导出 `exportRuleManifest`（当前注册规则的元信息），与自定义规则包导出是两种不同产物。

### 16.5 X 光聚焦与视觉口径

- 冲击波激活时：未波及节点 `opacity 0.2`、连线 `0.12`；靶点朱砂红、手术靶点靛青、冻结白名单琥珀虚线；过渡仅 `opacity / fill / stroke`，时长 160ms。初始加载与供应链扫描完成均不自动选中缺陷，画布保持素雅；仅在用户点击缺陷条目、架构节点或包级风险后进入 X 光。
- 点击缺陷条目在保持“缺陷”页签展开 5 行代码摘录（目标行行号 + 浅色底），同时计算冲击波并驱动画布 X 光；冲击波明细通过页签查看，避免展开内容被跳转覆盖。
- 顶栏收束为三列：品牌 / 项目切换 / 两个主操作；次级入口进入 `···` 菜单。项目切换外观按用户要求称“胶囊”，受 `visual-guard.md` 约束实际使用 3px 圆角矩形，不使用全圆角。
- 状态栏使用中文短标签，完整工程指标（SCC 三口径、五维分、语义模式）放入 `title` 悬停浮层。
- 快捷键：`R` 重置画布、`1 / 2 / 3` 切换内置样本、`Esc` 关闭浮层；输入框内不触发。
- 断点：`≤820px` 切换单列与底部“架构画布 / 缺陷与契约”标签；`≤560px` 隐藏次要状态格与徽章，零横向溢出。

### 16.6 第三轮验证基线

```bash
npm test
npm run audit:samples
npm run build
```

- 单元测试新增：健康评分确定性、64 / 74 门槛、Diff、快照 key、护照五轴；预设匹配与自定义规则包校验、`deploy-ready` 规则命中。
- 浏览器实测：`1440×900`、`1280×720`、`390×844` 三视口；X 光聚焦、护照与蓝图导出、规则包切换、复检对比、断网无代理降级。
- 服务端变量：`DEEP_AUDIT_BASE_URL`、`DEEP_AUDIT_MODEL`、`DEEP_AUDIT_API_KEY` 仅存在于服务端环境，前端只调用同源 `/api/deep-audit`。

---

## 17. 第四轮契约：生产级抗压、多栈解析与自检门禁

### 17.1 多技术栈解析（全部在 Worker 内，不增大主包）

- `FileLanguage` 扩为 `... | 'vue' | 'python'`；接入层白名单新增 `.vue`、`.py`，其余限额（400 文件 / 320 KB / 12 MB / ZIP 24 MB）不变。
- Vue SFC：`parser.vue-sfc` 按 `<script>` / `<template>` / `<style>` 拆分。脚本区把非脚本字符替换为空格并保留行号后交给 Babel；模板区 `v-html` 记为 `innerHTML` sink，`:innerHTML` 同理；样式区按 CSS 声明解析并保留原始行号。模板纯文本进入 `jsxTexts`，供 Emoji / 口号规则复用。
- Python：`parser.python-static` 为行级静态适配器，产出 `import` / `from ... import ...`（相对导入换算为 `./` 与 `../`）、`calls`、装饰器路由（`@app.get("/x")`、`@router.post`、`@app.route`）以及模块级 HTTP 端点。Python 标准库在 `graph/pythonStdlib.ts` 单点列为白名单，不生成外部包节点。
- Python 风险由规则层覆盖：`PY-001` eval / exec / `os.system` / `subprocess(..., shell=True)`（blocker，CWE-95；命令注入在明细中标注 CWE-78）；`PY-002` 硬编码密钥（blocker，CWE-798）。规则与 JS 规则同构，均输出可执行建议。

### 17.2 tsconfig / jsconfig 路径别名

- `graph/aliases.ts` 读取根级 `tsconfig*.json` / `jsconfig.json`，容忍注释与尾随逗号；支持 `compilerOptions.baseUrl` 与 `compilerOptions.paths`。
- 解析顺序：相对路径 → 别名（`prefix` 最长优先）→ 内置 `@/` `~/` → 绝对静态路径 → baseUrl → 裸包名。别名命中失败才继续后续分支，不改变既有行为。
- `buildGraph` 返回 `pathAliases` 条数，接入诊断显示「已应用 tsconfig/jsconfig 路径别名 N 条」。

### 17.3 大仓库风险子图

- `graph/subgraph.ts` 纯函数 `buildFocusSubgraph(graph, findings)`：
  - 必选：含阻断 / 警示 / 缺失缺陷的文件；入口文件；风险外部包；高耦合核心（`fanIn + fanOut` 降序，最多 12 个文件）。
  - 扩展：风险节点与核心节点的文件边 1 跳上下游；风险外部包节点单独保留。
  - 上限 48 个文件节点 + 相关包节点，按「风险 > 核心 > 邻接」与路径升序稳定裁剪；输出保持原 graph 顺序，禁止随机。
- 画布：文件节点 > 35 时默认风险子图，工具栏出现「风险子图 / 全量蓝图」切换并标注隐藏节点数；适应视野按内容高度计算，最小缩放 0.24；选中缺陷或节点后自动平移居中。
- 子图只影响渲染，不改变冲击波、契约与健康分输入。

### 17.4 修复收益预演与最小 Diff

- `health/projection.ts` 的 `projectFixImpact(input, checkedIds)` 用同一 `computeHealthSnapshot` 口径重算「清除勾选缺陷后」的就绪分，不写 IndexedDB、不改变当前快照。
- 缺陷抽屉在存在勾选时显示 `当前 → 预计` 与预计清零的阻断 / 警示数；汇总值取整，禁止伪造动画数字。
- `compiler/fixPreview.ts` 为确定性高频缺陷生成最小 Diff（`--- / +++ / @@` 三段式，上下文 2 行）：
  - 依赖升级：manifest 行替换为安全版本；依赖移除：删除 manifest 行并附移除理由。
  - 硬编码密钥：`.env` 行置空；代码行改为 `import.meta.env` / `process.env` / `os.environ` 读取。
  - 静态部署：`base` 改为 `'./'`。
  - DOM 注入：`innerHTML` / `outerHTML` / `document.write` 改 `textContent`；无法安全文本替换时返回空，不做猜测。
- Diff 预览只展示文本，不写文件；用户仍需把契约交给 TRAE 执行。

### 17.5 外部接口按需探针

- `ParsedFile.endpoints` 记录 AST 提取的绝对 HTTP(S) 端点（fetch / axios / WebSocket / XHR / Python requests / httpx），最多 8 条/文件。
- 探针只在用户点击时发请求，禁止自动批量探测；同源或跨域统一 `GET`、`cache: 'no-store'`、8s 超时。
- 跨域 CORS 失败后再发一次 `mode: 'no-cors'`：成功 → 「可达但缺少 CORS 允许头」；失败 → 「不可达或预检失败」。展示状态码、耗时毫秒与结论，不写入缺陷列表。

### 17.6 WCAG 2.2 对比度真算

- `audit/contrast.ts`：解析 `#rgb/#rrggbb/rgb()/rgba()`，按 WCAG 相对亮度公式计算 `(L1+0.05)/(L2+0.05)`，保留两位小数。
- 文本色取 `color`，背景优先同选择器最近声明的 `background` / `background-color`，其次页面级 `html/body/:root`，支持 `var()` 跨文件解析，缺省 `#FFFFFF`；阈值：正文 4.5:1，`font-size >= 24px` 或 `>= 18.66px` 且 `font-weight >= 700` 视为大字号 3:1。
- 新规则 `VIS-008`（视觉类，CWE-1059，warning）：每个文件聚合一条，明细给出实测比值与达标阈值，禁止词面猜测。

### 17.7 语义深诊容错、进度与压缩率

- `schema.ts` 的 JSON 修复链：剥离 BOM / Markdown 围栏 → 去 JS 注释与尾随逗号 → 智能引号归一 → 补全未闭合括号 → 逐级解析；仍失败才报错。
- 字段缺失容错：`nodes` / `findings` / `contractHints` / `skillMarkdown` 缺失按空数组处理；`summary` 缺失但有其他产物时生成确定性摘要；只有完全无产物才判为非法。
- `DeepAuditSlice` 新增 `sourceChars`；压缩率 = `1 - charCount / sourceChars`，前端摘要展示「压缩 N% · 约 Nk tokens」；切片不小于源码时显示「Nk 字符滑窗」，不展示负压缩。
- 深诊进度分三段：构建切片 → 请求同源代理 → 解析模型 JSON；每段为真实阶段，不显示假进度数字。

### 17.8 URL 直达与分享

- 支持 `?repo=owner/name`、`?repo=https://github.com/owner/name`、`#repo=owner/name` 自动加载公开仓库；`?sample=` 与 `?file=` 保持兼容。
- 项目胶囊菜单提供「复制分享链接」：GitHub 来源输出 `?repo=owner/repo`，内置样本输出 `?sample=<id>`；剪贴板失败时回退为只读文本输入，不弹错误横幅。

### 17.9 机器可读契约 `public/llms.txt`

- 描述能力边界（Layer 0 零 Key、断网可用）、规则包格式、契约三件套输出、隐私约束与禁止事项；随构建产物发布。

### 17.10 `npm run audit:self` 自检门禁

- `scripts/audit-self.ts` 直接调用自身 `normalizeFileSet → parseProjectSync → buildArchitectureGraph → runAudit` 扫描 `src/`。
- 忽略机制 `scripts/self-audit.config.json`：只允许两类条目——`prefix`（目录级，必须写理由）与 `{ file, ruleIds, reason }`（规则定义字面量或故意保留的测试样本）。禁止忽略 `core`、`components`、`state`、`lib` 整体。
- 门禁：阻断缺陷必须为 0；就绪分按健康分公式计算且 ≥95；命中忽略条目必须打印并说明理由。
- 忽略仅用于「规则自身的模式字面量」与「内置样本」，不得用于掩盖真实缺陷。

### 17.11 第四轮验证基线

```bash
npm test
npm run audit:samples
npm run audit:self
npm run build
```

- 新增单元测试：风险子图确定性、tsconfig paths、Vue SFC、Python 解析、WCAG 对比度、修复收益预演、深诊 JSON 容错。
- 浏览器实测：`1440×900`、`1280×720`、`390×844`；含一个真实中等规模公开仓库的加载与子图切换；断网刷新后 Layer 0 闭环不变。

### 17.12 派生警示墨色令牌（视觉规范补充）

- WCAG 真算暴露原有 `--seal-warn: #B7791F` 在小字号文本上仅约 3.2:1，低于 AA 4.5:1。
- 新增 `--seal-warn-ink: #8A5A12`，只用于小字号文字（印章、分组头、状态徽章）；`--seal-warn` 继续承担边框、底色与图形语义。
- 该补充不新增第四种强调色，属于同一琥珀色族的明度派生；原令牌值保持不变，避免破坏既有视觉基线。

### 17.13 元信息灰阶对比度校正

- 原 `--ink-3: #7A7C73` 在 `--rail` 背景上仅约 3.78:1，低于 WCAG 2.2 AA 正文阈值；该令牌被 66 处 7–9.5px 元信息使用，属于系统性可读性问题。
- 将 `--ink-3` 调整为 `#6A6C63`（paper 约 5.1:1、rail 约 4.7:1），保持同一灰阶语义与层级关系，不新增强调色。
- `--ink` / `--ink-2` / 风险色与所有布局、字号、间距不变；该调整只提升对比度。

### 17.14 GitHub API 限额透明失败

- 匿名 GitHub API 限额（60 次/小时）耗尽时，保持明确错误提示，不静默降级为残缺图谱。
- 批量拉取时若失败文件数超过成功数，判定为「失真风险」，直接中止并提示改用仓库 ZIP / 本地文件夹；少数失败仍按原逻辑写入诊断。
- 不使用第三方 CORS 代理绕过 GitHub 限额；codeload ZIP 因浏览器跨域策略不可直接读取，不作为前端兜底。

### 17.15 视觉交互增强层（比赛版）

- 在 §17.12–§17.14 的对比度与克制动效基线上，增加一层「仪器感」反馈；不改变布局、字号体系、风险色语义与信息层级。
- 允许：按钮 hover / active 位移与 1px 内阴影、点击落点脉冲环、标签页 2px 指示条滑动、画布 96px 主网格与四角准星、分析完成一次性扫描线、空态镜片准星线稿、状态灯呼吸、浮层 160–240ms 入退场。
- 仍禁止：紫蓝赛博渐变、霓虹发光、大面积毛玻璃、重阴影、Emoji、外链字体、胶囊按钮、装饰性 3D 元素。
- 动效上限：单次 ≤ 1100ms；循环动效仅限 `lens-rotate`（120s）与 `led-breathe`（3.2s）；`prefers-reduced-motion: reduce` 下全部关闭。
- 点击脉冲由 `src/components/ClickPulse.tsx` 在 `pointerdown` 时生成，只读坐标、不读写业务状态；不参与 ID、排序或契约文本，满足确定性约束。
- 扫描线仅在 `phase === 'ready'` 且图非空时挂载，按来源重建一次；不得在缺陷点击或重渲染时反复播放。
- 空态镜片线稿与状态灯属于说明性装饰，不承载业务信息；`aria-hidden="true"`，不得替代可读文案。

### 17.16 比赛版排版与按键可读性上调

- 顶栏 46→50px、状态栏 24→26px、标签页 36→40px、右抽屉上限 408→430px；画布工具栏与底栏同步 +2/3px。
- 正文基准 12→12.5px；缺陷标题 11→12px、文件位置 8.5→9.5px、代码摘录 8.5→9.5px；样本标题 11→12px；引导正文 11.5→12px；印章与规则 ID 上调 0.5–1px。
- 字体栈加入 MiSans / HarmonyOS Sans SC / PingFang SC 等系统可用回退，等宽栈优先 Cascadia Code / JetBrains Mono；仍不引入任何外链字体。
- 按钮高度 26→28px；主按钮增加 15px 计数徽章，语义深诊按钮增加状态灯（idle / running / done / error / off）；桌面显示「更多」，≤560px 回退为省略号。
- 375px 实测 `documentElement.scrollWidth = 375`，无页面级横向溢出；按钮保持 2px 圆角与 1px 边框，不引入胶囊或大面积填充。

### 17.17 去模板化视觉层（比赛版）

- 空态改为非对称双栏：左侧价值说明 + INPUT / OUTPUT / LIMIT 规格表，右侧 `SPECIMEN / 03` 蓝图小图（6 节点、热点边、冲击波虚线、X-RAY FOCUS 图例）；下方为全宽 CTA 与四步管线。
- 品牌标由文字改为镜片 / 准星线稿；项目胶囊加入条码；标签页加入 01 / 02 / 03 编号；缺陷行加入严重度 2px 脊线；样例卡加入 01 / 02 / 03 索引。
- 主按钮使用右上 7px 切角（`clip-path`），切角边加 1px 深靛线；焦点态改为 2px 内描边，避免裁切外轮廓。
- 空态样例摘要单行省略，完整文本通过 `title` 提供；空态卡片装不下时使用 `safe center` 从顶部开始滚动，禁止裁掉标题与状态灯。
- 空态隐藏右抽屉、移动端面板切换器与画布工具栏，让样张独占全宽；卡片 760→900px，样本改为三列目录，右侧放深墨技术图纸标题块（LAYER / SHEET / REV / DATE）。
- 缩放控件从顶栏移入画布左下浮动簇（参考 tldraw / Excalidraw 的画布工具簇）；空图时不渲染，≤560px 隐藏。
- 状态栏删去「行数 / 扫描」两项重复信息；接入路径由 3 条收敛为 2 条；「更多」菜单不再重复「演示」入口。
- 仍遵守：无外链字体、无紫蓝渐变、无毛玻璃、无 Emoji、无胶囊按钮、无装饰性 3D。

### 17.18 现代简约主题（比赛版 v2）

- 视觉方向：现代简约 + 产品化。浅灰底 `#F6F7F9`、白色卡面、黑色主按钮、蓝色 `#2563EB` 强调；风险色仍为红 / 琥珀 / 绿，只表达风险语义。
- 排版：正文 14px；Hero 56 / 40 / 34px 三档；系统无衬线；等宽只用于路径、行号、CWE、规则 ID 与数值。
- 形状：按钮 8–10px、卡片 12–14px 圆角；阴影模糊 ≤20px；不使用毛玻璃、紫蓝渐变、Emoji、外链字体与胶囊按钮。
- 结构：空态改为完整落地页（Hero + 产品预览 + 三个问题 + 60 秒闭环 + 真实样本 + 页脚）；工作台改为白色画布卡 + 白色抽屉卡 + 极简状态栏；顶栏 64px，空态隐藏抽屉、工具栏与状态栏，载入后恢复。
- 交互：画布左下浮动缩放簇（参考 tldraw / Excalidraw）；顶栏黑色主按钮；品牌与项目菜单新增「返回首页」，用于从工作台回到落地页。
- 参考来源：tldraw / Excalidraw 的画布工具簇；Linear / Raycast 的紧凑元信息与隐藏式菜单；现代 SaaS 的留白与卡片层级。仅参考交互与版式，不复制代码。
- 自检：2026-12 重构后 `npm run audit:self` 仍为 100 / 100；VIS-004（圆角 <16px）与 VIS-005（阴影模糊 <24px）继续生效。

### 17.19 桌面端（Electron）与本地项目哨兵

- 方案选择：Electron 45.6.1 + electron-builder 26.18.0。环境缺少 Tauri 所需的 MSVC `cl.exe`，Electron 可在现有 Node 工具链下直接产出 Windows x64 便携版与 NSIS 安装包。
- 加载协议：注册 `vibelens://` 为 standard / secure / supportFetchAPI 的自定义协议，由主进程把请求映射到打包后的 `dist/`；保留 Web Worker，避免 `file://` 下 Worker 被拦截。
- 进程边界：`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`、无 remote 模块；渲染层只能调用 preload 暴露的白名单方法（项目、窗口、监听、`.trae/`）。
- 本地读取：递归遍历项目目录，忽略 `node_modules / dist / build / .git / .trae / release / 二进制与媒体`；单文件 320 KB、总量 12 MB、最多 400 文件；不跟随越界符号链接。
- 文件监听：`fs.watch` 递归 + 360ms 去抖；变化路径经 IPC 回到渲染层，由 Web Worker 只重解析变更文件并合并文件集，保留当前选中节点 / 缺陷；可暂停与恢复。
- `.trae/` 写入：只允许写入项目根下 `.trae/`；写入前预览目标路径、是否存在与现有内容；支持覆盖 / 合并两种模式；拒绝绝对路径、`..` 穿越与目录逃逸；返回逐文件结果与错误。
- 启动与 E2E：支持 `VIBELENS_OPEN` 指定启动项目；`project:open-at` 仅在 `VIBELENS_E2E=1` 时开放，用于自动化验证，生产双击不暴露任意路径读取。
- 打包：`npm run desktop:pack` 产出 `release/VibeLens-<version>-portable.exe`；`npm run desktop:installer` 产出 NSIS 安装包；`release/` 与下载缓存不进入 Git。
- 打包可靠性：`build.electronDist` 指向 `node_modules/electron/dist`，electron-builder 直接复制本地 Electron 运行时，不再依赖镜像下载；NSIS 工具与图标工具仍走 electron-builder 缓存。
- 验证：打包后的 portable EXE 实测可启动、加载 `vibelens://app/index.html`、识别桌面桥、绑定 3 文件测试项目、切换监听、写入 `.trae/rules/packaged-smoke.md`、打开命令面板与深色主题。

### 17.20 驾驶舱信息架构与双主题

- 导航：左侧 `WorkspaceRail` 固定六站——总览、架构、风险、修复、时间、发射；状态保存在 Zustand `view`，命令面板与引导流程复用同一 `setView`，不做伪路由。
- 总览：就绪分、五维评分、风险快照、优先缺陷、四层架构计数、变更摘要、发射摘要与桌面监听条，全部读取真实 store 与分析结果。
- 风险中心 / 修复工作室：全宽承载既有 `DefectPanel` / `ContractPanel`，不复制业务逻辑；修复工作室显示契约 ID 与桌面写入入口。
- 时间机器：读取 IndexedDB 健康快照历史（去重、60 条上限），任选两次调用既有 `diffSnapshots`；无历史时显示真实空态。
- 发射台：七项检查由真实 findings、供应链状态、部署规则、架构分区、视觉规则与移动端证据计算；缺证据时明确「未检查」。
- 源码显微镜：浮层按真实文件内容渲染行号、风险行、同文件缺陷、imports，复制修复上下文；不修改源码。
- 主题：`data-theme="darkroom"` 切换深色令牌；浅色审计在计算对比度时剥离 `[data-theme]` 变量块，避免深色令牌污染浅色主题判定。
- 可调分栏：架构页网格第三列为 `--drawer-w`，指针拖动与方向键调整 340–640px，`localStorage` 持久化，双击复位；移动端隐藏分隔条并回退单列。
- 命令面板：`Ctrl/Cmd + K` 打开；只提供命令、视图、样本、文件与缺陷的确定性条目，不提供自由文本输入，避免安全扫描对受控输入的误报。
- 响应式：≤820px 保留单列与底部面板切换器；桌面画布 `ResizeObserver` 在分栏拖动时重算缩放，避免节点溢出。

### 17.21 光学艺术语言与滚轮修复

- 品牌标记：32 视图 / 512 资产两套矢量几何，圆镜沿垂直光轴分为实心与留白两半；外圈刻度、虚线轨道与蓝色焦点构成「镜」的抽象。应用内用 `BrandMark` 内联 SVG，favicon / PWA / Windows 图标由同一 SVG 派生。
- 落地页艺术层：`lens-art` 以 420×420 光学图纸承载同心圆、六边光圈与轴线；`landing` 左侧刻度尺与 `VL / 2026` 竖排索引；点阵纸底用 22px 径向点阵；`preview-card` 四角注册标记；章节标题接 1px 引线；样本卡与功能卡加入镜头圆环局部。
- 工作台艺术层：主区与侧栏使用同一 22px 点阵纸底；侧栏右缘 10px 刻度尺；侧栏底部 42px 光圈徽记；全部 `pointer-events: none`，不进入可访问名称与业务数据。
- 双主题：深色主题下点阵改为 4.5% 白色，镜头图纸线条继承 `--line / --line-strong`，蓝色焦点切换为 `#3b82f6`；不新增紫蓝渐变或毛玻璃。
- 滚轮修复：`GraphView` 的缩放监听不再拦截 `.landing-wrap` 内的 wheel；落地页 `overflow-x: hidden / overflow-y: auto`；风险中心 `.defect-list` 独立 `overflow-y: auto`，发射台沿用整卡滚动，时间机器沿用 `.timeline-layout` 滚动。
- 窗口按键：桌面端改用 3 个内联 SVG 图标按钮（最小化横线、最大化方框、关闭叉），34×32px、分组 1px 边框与分隔、9px 圆角；关闭键悬停 `--seal-block`；`-webkit-app-region: no-drag` 保持可点击。
- 图标一致性：`public/logo.svg`、`favicon.svg`、`icons/icon-192/512` 与 `icon-maskable-512` 全部更新；manifest 背景 / 主题色同步为 `#f6f7f9`。



### 17.22 光学编辑部 v3（品牌、全站 UI、滚动与窗口交互）

- 设计研究：Linear 的「结构应被感受而非看见」与更暖的中性灰、更少分隔线；Raycast / Linear 命令面板的焦点保持、分组层级与键盘状态；Vercel Geist 的紧凑字距、4px 网格与高对比色；Apple HIG 的内容优先、原生窗口控件与可预期行为。只借鉴方法，不复制页面。
- 视觉方向：Optical Editorial。暖纸 `#F1F0EA`、墨黑 `#121418`、钴蓝 `#2149D8`、铜色 `#A85D2A`；展示标题使用紧凑负字距，正文 13–15px，等宽只用于数据、路径、行号、CWE 与规则 ID。
- 品牌标记「半镜 · 半光圈」：圆镜右侧为实心镜面，左侧四道光圈叶片，钴蓝焦点是全系统唯一高饱和强调色。探索路径：折光码线（A）、六叶光圈（B）、半镜（C）、半镜 + 光圈融合（D）；最终采用 D。资产位于 `public/brand/`：`mark-ink.svg`、`mark-ivory.svg`、`lockup-light.svg`、`lockup-dark.svg`、`app-icon.svg`；品牌板与方向稿位于 `docs/brand/`。
- 布局重构：顶栏改为品牌 + 左对齐项目面包屑 + 右侧操作组，不再使用居中的 Web 式胶囊；左侧导航 78px，激活态为白色仪器板 + 2px 钴蓝内标；总览从 3×2 卡片网格改为「就绪分横带 + 焦点队列 + 右侧仪器读数」；风险、修复、时间、发射页去掉外层大卡片，改为编辑式页面骨架。
- 设计系统：字体、间距、圆角、阴影、边框、图标、按钮、输入、弹窗、动效统一在 `src/styles/optical.css`；圆角 4–14px，阴影模糊 ≤20px，禁止大面积毛玻璃；浅色与深色共用语义令牌，风险色只表达风险。
- 设置页：新增 `SettingsOverlay`，可切换 Gallery / Darkroom、完整 / 精简动效、舒适 / 紧凑密度，并展示本地项目监听状态与版本；密度/动效写入 `localStorage` 与 `data-density` / `data-motion`，全站生效。
- 命令面板：保持命令导航模式，重绘为 640px、分组列表、钴蓝内标选中态；新增「打开设置」命令；不引入自由文本输入，避免安全扫描器对受控输入的误报。
- 滚轮修复：`GraphView` 的 wheel 监听在 `.landing-wrap` 存在时直接返回，不再对落地页调用 `preventDefault`；风险中心 `.defect-list` 独立滚动；发射台与检查器正文补齐 `overflow-y: auto`；所有滚动容器加 `overscroll-behavior: contain`，避免滚动链锁死。
- 移动端：覆盖桌面三栏规则，恢复横向导航与单列工作区；总览单列、发射检查两行网格、设置全屏；画布四列在 ≤560px 压缩到 64px 列宽并隐藏节点元信息，避免节点互相覆盖或被裁切。
- 窗口交互：Electron 主进程新增 `window:state` 与最大化/还原事件；preload 暴露 `windowState` / `onWindowState`；标题栏双击最大化/还原，按钮在最大化时切换为还原图标；窗口键为 46×32px、无外框、关闭键红色悬停，符合 Windows 使用习惯。
- 验收：1920×1080 / 1440×900 / 1280×720 / 375×812 四档实测无横向溢出；落地页、总览、风险、发射、源码、设置滚轮均通过；Electron 标题栏按钮、最大化图标、双击与滚轮通过。

### 17.23 阅读体验、字体层级与搜索便利性

- 字体选择：继续采用系统字体优先，不引入外链或大体积中文字体。拉丁优先 `Segoe UI Variable Text/Display`（Windows 11）、`SF Pro`（macOS）；中文回退 `MiSans / HarmonyOS Sans SC / PingFang SC / Microsoft YaHei UI / Noto Sans SC`；等宽使用 `Cascadia Code / SF Mono / JetBrains Mono / Consolas`。理由：中文字形覆盖、离线可用、桌面原生渲染均优于强行捆绑 Inter/Geist。
- 排版基线：正文 14px / 1.62；页面主标题 38px / 1.1；区块标题 28px；卡片标题 14.5–16px；元信息 10–11.5px；命令面板输入 14px；源码 12px / 1.65；所有数字启用 `tabular-nums`。8px 仅保留装饰性编号，不承载正文。
- 阅读优化：标题 `text-wrap: balance`、正文 `text-wrap: pretty`；路径单行省略 + `title` 完整路径；风险正文 12.5px / 1.7；健康分下方直接展示五维权重 `安全30 / 供应链20 / 部署22 / 架构14 / 视觉14`；就绪分 title 说明阻断封顶规则。
- 命令面板：新增受控搜索框，覆盖命令、视图、全部文件路径、全部缺陷、外部模块与 41 条规则；按标签 / 提示 / 分组 / keywords 本地过滤；分组标题、空结果提示、方向键选择、Enter 执行、Esc 关闭、活动项滚动入视；不发送任何网络请求。
- 便利性：缺陷 `path:line` 与源码路径支持复制并显示「已复制」；上次工作区写入 `localStorage` 并在项目载入时恢复；设置页新增「重置外观与视图」。
- 交互控件：按钮 30–32px 高、输入 28px、筛选 chip 28px、检查器标签 46px；统一 hover / active / focus / disabled；复制按钮停止事件冒泡，不触发行选中。

- 下一步建议：总览在焦点队列下方新增 `NEXT` 条，按真实阻断 / 警示 / 就绪分给出「进入风险中心」「查看警示」「打开发射台」之一，不伪造任务状态；点击直接切换视图。
- 超宽屏：≥1600px 时总览与结果页最大宽度 1640px 居中，避免 1920 下正文行宽过长；架构画布保持全宽。

### 17.24 折光 v4（品牌重塑、单一样式体系、滚动架构重写）

- 设计研究（只借鉴方法）：Linear 的 4px 网格 / 32–40px 行高节奏 / hairline + 表面阶梯 / 单一强调色只做标点 / tabular 数字；Raycast 的命令面板行解剖、底部动作条与统一线宽图标；Vercel Geist 的按用途分组字阶、200 级灰阶、极轻阴影与按钮类型纪律；Apple HIG 的窗口 frame + body、28px 控件与克制反馈；Stripe 的负扩散阴影与全局统一动效曲线；Figma 的工具栏 + 面板 + 画布分区。
- 品牌标记「折光镜」：2px 镜筒环 + 两个偏心圆相减得到的折光月牙（开口指向右上）+ 悬在开口处的钴蓝菱形焦点 + 9 点 / 6 点两处铜色校准刻度。语义为「把代码结构折射成可读的像」。单色版本同样成立。资产：`public/brand/{mark-ink,mark-ivory,lockup-light,lockup-dark,app-icon}.svg`、`public/favicon.svg`（含 `prefers-color-scheme` 适配）、`public/logo.svg`；`public/icons/*.png` 由 `scripts/render-icons.cjs` 用 Electron 从 `app-icon.svg` 渲染，不引入新依赖。
- 样式体系收敛：删除 `app.css` / `modern.css` / `optical.css` 三代叠加（230KB），改为单一体系 `tokens.css`（令牌 + 基础层）、`shell.css`、`views.css`、`workbench.css`、`overlays.css`、`landing.css`、`responsive.css`；设计令牌唯一来源为 `tokens.css`。
- 令牌变更：暖纸 `#F2F1EC`、墨黑 `#14161A`、钴蓝 `#1F4AE0`、铜 `#A85D2A`；新增 `--panel-sunk`、`--indigo-deep`、`--copper-soft` 与四组 `--seal-*-soft`；圆角 4–12px；阴影全部为负扩散且任意 px < 24；动效只用 `transform` / `opacity`，统一曲线 `cubic-bezier(.16,1,.3,1)`。
- 对比度纪律：任何 `color` 声明必须与其 `background` 写在同一条规则内并满足 WCAG AA；装饰性分隔符用 `opacity` 而非浅色 `color`。`npm run audit:self` 逐条校验，当前 0 finding / 就绪分 100。
- 滚动架构（根因与修复）：① `.app-shell` 由「grid 行模板」改为纵向 flex——复检提示条出现时会多出一个 grid 子元素，把主工作区挤进 26px 的状态栏轨道，导致整页无法滚动；改为 flex 后主工作区恒为唯一可伸缩行（实测注入提示条：工作区 830px → 798px，仅减少提示条自身高度）。② 取消「`.drawer-body` 与 `.defect-list` 同向嵌套滚动 + `overscroll-behavior: contain`」造成的滚动锁死，改为每个区域单一滚动容器（`.drawer-body` / `.view-body` 固定 `overflow: hidden`，由 `.defect-list` / `.panel-scroll` 承担滚动）。③ 画布滚轮仅在「有节点且未到缩放边界」时拦截；空态落地页、无节点、到达边界一律放行。④ 弹窗内 `.source-code` / `.trae-write-list` 不再独立滚动，统一由 `.vl-overlay-body` 承担。
- 窗口与控件：标题栏 46px，窗口控制键 46px 宽、撑满标题栏高度、无边框、悬停底色、关闭键悬停 `#C42B1C`；最小化 / 最大化 / 还原 / 关闭图标改为 Windows 11 几何；按钮体系统一为 primary / secondary / quiet / icon / segmented / toggle，按下 `scale(0.975)`。
- 移动端：≤700px 隐藏演示 / 主题 / 命令面板 / 语义深诊，保留主操作与更多菜单；≤560px 隐藏画布节点元信息、装饰性刻度文字并收敛项目面包屑宽度，标题栏不再出现裁切。
- 验收：1920×1080 / 1440×900 / 1280×720 / 375×812 四档 `documentElement.scrollWidth - clientWidth = 0`；用 Electron `sendInputEvent` 真实滚轮验证落地页（+420px）、总览（1280 与 375 分别 +129 / +420px）、缺陷列表（+132 / +312 / +420 / +420px）均可滚动，画布滚轮只改变缩放（100% → 112%）；`npm test` 52 项通过、`npm run build` 零错误、`npm run audit:samples` PASS、`npm run audit:self` 0 阻断 / 就绪分 100。

### 17.25 小字可读性全站校正（Windows 渲染）

- 起因：顶栏「接入项目 / 内置样本」弹层的样本说明在 Windows 上发虚。三个因素叠加——等宽小字 + `--ink-3` 偏浅 + 全局 `-webkit-font-smoothing: antialiased` 削细笔画。同一配方在架构图、落地页预览卡、各类徽标上重复出现（最小 8px，预览卡缩放后仅 6.65px）。
- 灰阶：浅色 `--ink-3` 定为 `#565A62`（纸面约 6.2:1，顶栏底实测 6.46:1；§3 规范原值 `#63676F` 约 5.1:1）。暗室 `#8D9098` 不变（`--panel` 上约 5.6:1）。
- 字号：全站下限 11px（`--fs-10`），徽标、标签、序号、占位文字一律适用；写死的 8 / 9 / 10.5px 全部清除。例外只有带字距的拉丁字标（`.brand-sub`、`.stage-label` 10px）与画布内文字（节点名 11px、节点元信息 10px、层头计数 10.5px）。
- 字重：等宽 + `--ink-3` + ≤12px 的元信息统一 500。实测 11–12px 的 Geist Mono 从 400 到 500 墨量增加约 6–9%，600 增加 15%，取 500 与正文拉开又不抢眼。
- 画布：`NODE_HEIGHT` 32→34，节点名 / 元信息基线 13 / 24 → 14 / 27；节点名截断系数 5.6 → 5.9（11px 下的最宽文件名），元信息与外部包名补上按宽度截断（此前包名从不截断，窄屏会冲出节点框和画布）。画布三级墨色 `--scope-ink-3` `#7E848D → #8B919A`：节点文字落在节点框而不是画布底色上，原值在节点框上只有 4.35:1（悬停 3.89:1），新值为 5.16:1 / 4.62:1；目标节点带钴蓝底色，其元信息改用 `--scope-ink-2`（6.9:1）。
- 弱化节点：冲击波模式下未受波及的节点由 0.32 提到 `--node-dim: 0.55`（两条规则共用一个变量），节点名从 2.56:1 回到 5.09:1，仍明显低于受波及节点；其元信息保持在约 2.6:1，属于刻意的弱化态（0.5 时节点名实测 4.44:1，不达标）。
- 占位文字：此前只有命令面板指定了占位色，其余输入框用浏览器默认 `#757575`，暗室 `--panel-raised` 上仅 3.63:1。基础层新增 `::placeholder { color: var(--ink-3) }`。
- 顺带修复：`ingestRaw` 与 `reset` 用模块加载时算好的 `INITIAL` 覆盖状态，本次会话切换过的主题会在载入项目或返回首页时被冲回旧值，而 `localStorage` 仍是新值（主题按钮因此要点两次）。两处改为保留当前 `theme`，回归测试 `tests/theme-preference.test.ts`（去掉修复时两条均失败）。
- 验收：临时 Playwright 扫描（未入库）遍历 6 个视图 × 3 个抽屉页签 × 8 个浮层 × 两个主题 × 1440 / 1280 / 375，逐个文字节点实测字号与对比度（按真实底色求值：SVG 文字取同组的节点框，组不透明度同时作用于底色）——非禁用且 ≥ 11px 的文字对比度不足者 0 组，非弱化态的小字最低 4.62:1，三档宽度均无横向溢出；`npm test` 87 项、`npm run build`、`npm run audit:self` PASS。

---

## 18. 可解释影响链、持久修复会话与证据化复检

### 18.1 影响证据与建议顺序

- `graph/impact.ts` 从真实 graph + Blast Radius 还原确定性最短路径；`ast-direct` 与 `ast-transitive` 只表达 import 证据，`literal-inferred` 只表达相同字面量，界面必须标注“推断影响”。
- `audit/priority.ts` 只生成处理顺序。依据为严重度、冲击指数、置信度、入口可达证据、SCC 与靶点成本；所有加减分必须在 UI 可见，不参与健康分、契约 ID 或核心输出。
- 风险搜索覆盖标题、路径、规则、CWE、类别与说明；筛选与排序本地记忆，搜索词默认不持久化。

### 18.2 项目身份与历史明细

- `HealthSnapshot.key` 保持原有路径集合 revision，不改写旧数据；新增 `projectId` 作为新历史索引。样本使用 sample ID，GitHub 使用 `owner/repo@ref`，桌面使用规范化真实根目录。
- 普通 Web 文件夹 / ZIP 没有持久句柄；只有活跃修复会话能在重新选择时延续结构变化身份。无法可靠识别时必须建立新基线，不得合并同名项目。
- 新快照可包含 `filePaths / edgeIds / findingIds / findingFingerprints / layerFiles`；旧快照缺字段时对比显示“未记录”，不能解释为“没有变化”。
- IndexedDB `vibelens-health` 升级新增 history.projectId 索引与 repair store；读取合并 projectId 和已知旧 revision 别名，按时间 + 明细签名去重。

### 18.3 修复会话与风险匹配

- `RepairSession` 保存 projectId、编译产物、基线、已脱敏的基线 Finding、冻结文件哈希、复检状态和别名；只存本机，不上传，不保存完整项目源码或 `scope.literal`。
- 风险复检先匹配精确 ID，再匹配 `ruleId + file + origin + scope + 脱敏规范化证据` 的稳定指纹。位置移动单独标记；重复指纹或证据变化保持歧义 / 仍存在，禁止自动判定成功。
- 规则预设必须与基线一致。供应链 pending / degraded、语义未按同类能力复扫时结果为 `inconclusive`；未执行的外部能力不计为通过。
- `pass` 只表示“静态复检通过（已执行范围）”；构建、运行时和 TRAE 执行仍需外部验证。冻结缺失 / 变化、新增风险、仍存在风险和就绪分下降均为失败证据。

### 18.4 体验与桌面安全补充

- 主题偏好支持 gallery / darkroom / system；system 由 matchMedia 解析，已有明确偏好兼容，分析结果不受主题影响。
- 模态浮层使用原生 `<dialog>.showModal()`，由浏览器提供焦点约束、Esc 与焦点返回；不重复实现 focus trap。
- 图谱搜索、图层和 SCC 筛选只改变渲染，不改变分析输入。源码显微镜以当前风险行为中心显示长文件窗口。
- `.trae` 预览返回现有内容哈希，写入携带 expected hash；主进程重新读取比对，冲突拒绝覆盖。写入采用同目录临时文件 + flush + 原子替换，失败清理临时文件并逐文件报告。
  - 2026-12-17 核对：这一条尚未实现。`electron/main.cjs` 的 `writeTrae` 是直接 `writeFile`，没有临时文件与原子替换，也没有 expected hash 比对；已实现的只有路径校验（仅 `.trae/`、不得越出项目目录）、覆盖与 Markdown 追加两种模式、逐文件报告错误。对外文案一律按这个实际行为描述，不写“原子替换”。
- ZIP 使用受限流式解压，限制展开条目、单文件与总字节，并拒绝路径穿越。
- 演示修复仅作用于内置样本的内存副本，与预览共用确定性文本变换；真实重扫后才能显示复检结果，不写样本文件或用户项目。


## 旗舰工作空间（0.2）

[设计依据、页面与浏览器验收](flagship-workspace.md) · [视觉约束与双主题令牌](../.trae/rules/visual-guard.md)。

命令结果直接定位文件、规则或架构节点。工程注意力排序可追溯至扫描与依赖图。代码阅读、风险详情、修复边界与复检共享文件位置；模拟与 AI 研判使用独立来源标识，基础健康快照只纳入确定性规则和供应链证据。

### 独立复核与补齐（2026-12-11）

- 复核方式：在独立会话中重新运行五项门禁与运行时采样，不采信交付文档的自述数字。基线：`npx tsc --noEmit` 零错误、20 个测试文件 121 条通过、`npm run build` 成功、`audit:samples` 三样本 PASS、`audit:self` 零发现 / 就绪度 100。
- 运行时文字：自写脚本遍历 6 视图 × 3 抽屉页签 × 8 浮层 × 双主题 × 1440 / 1280 / 375，共 256 条低于阈值的采样；非禁用且 ≥ 11px 的对比度不足 0 组，字号不足 11px 仅剩品牌副标 10px 与架构层计数 10.5px 两处例外。
- 弱化节点：改为「次级墨色 + 更深节点底色」而不是降低组不透明度。实测常态节点名 13.24:1 / 元信息 7.5:1，目标节点 12.18:1 / 6.9:1，弱化节点 8.16:1 / 8.16:1（5 个弱化节点取最低值）；上一轮 2.6:1 的问题已消除。
- 和弦快捷键修复：等待态原先绑定到注册表里第一条 G 和弦，导致 G A / G R 等只在按 O 时命中。改为记住前缀、在全部同前缀和弦里解析第二键；新增 `tests/shortcuts.test.ts`（15 条）覆盖注册表唯一性、Ctrl/⌘ 等价、全部 G 和弦、和弦优先于同键单步、落地页 / 项目条件与列表内快捷键不进全局。
- 新增交互：风险行与架构节点的右键菜单（先选中再弹菜单，键盘可操作，Esc 只关菜单，关闭后焦点归还）；风险列表 J / K / X / Enter；命令面板命中字符高亮（与搜索共用 `fuzzyMatch` 区间）；窄屏风险工具栏的动作按钮允许换行，不再截断「规则与扩展」。
- 总览：健康读数在快照落盘前先给出「端侧预览」——用当前确定性发现即时计算，供应链一维标注「核验中」并画虚线环占位，不写入快照与历史；供应链核验完成后自动切换为正式读数。「风险分布」由含义不明的比例条改为文件点阵：一个方块一个文件、颜色是该文件最严重的风险，表头与图例写明编码。
- 契约质量检查复核：截取真实编译结果（3 条阻断 → 3 个靶点 / 8 个冻结文件 / 冲击指数 51），七项检查逐条成立（目标、白名单、冻结基线、范围互斥、验收条件、交付文件、范围外阻断提醒）。
- 性能独立实测（内存生成 180 文件项目，真实 Worker 管线）：接入到就绪 165ms，180 节点 / 616 边 / 8 组循环；优先级冷算中位数 4.8ms；平移 36 次与 Ctrl+滚轮缩放 12 次期间最长帧间隔 5.0ms / 8.3ms，无超过 50ms 的帧、无长任务；切换总览 13ms、风险中心 38ms、架构页首次挂载 111ms。
- 隐私边界复核：语义深诊预切片只发送路径、分层、行数、调用类型与规则位置，校验层拒绝携带源码片段或入口正文的请求；服务端提示词与设置页、顶栏说明一致。
- 说明：1 倍截图目检在本轮出现三次误判（弹层序号、按钮与表格间距、窄屏画布裁切），均由 DOM 测量推翻。凡是「重叠 / 裁切 / 对齐」类结论，以 DOM 矩形与像素统计为准，不以缩略图观感为准。


## 19. 深度演进契约（0.3）

### 19.1 最小影响拆环建议（`cycleBreak`）

- 纯函数 `recommendCycleBreaks(graph)` 为 `graph.cycles` 中的每个强连通分量（SCC）计算优先断开的 `import` 边。
- 候选边均通过 `simulateChange(graph, { kind: 'remove-edge', from, to })` 做真实图推演校验，按五级确定性次序排序：
  1. 环分量减少越多越优先（`cycleDelta` 升序，负值优先）；
  2. 逆向跨层跨度越大越优先（按 `LAYER_ORDER` 比较 `fromRank - toRank`）；
  3. 引入符号数越少越优先；
  4. 推演波及文件数越少越优先；
  5. 路径码点序兜底。
- 架构探索页的「循环依赖」视图、架构推演沙盘与 TRAE SOLO 修复契约均复用该纯函数，不得硬编码拆环结论。

### 19.2 后端与全栈安全规则扩展

| 规则 ID | 类别 | CWE | 严重度 | 覆盖栈 | 检测目标 |
|---|---|---|---|---|---|
| `SEC-008` | `permission` | `CWE-89` | `blocker` | JS / TS / Python / Go | SQL 语句字符串拼接、模板插值或 f-string / `%` / `.format()` 注入 |
| `SEC-009` | `permission` | `CWE-22` | `blocker` | JS / TS / Python / Go | 文件系统路径拼接 / 读取直接消费请求参数且缺少 `basename` / `realpath` / 前缀边界校验 |
| `SEC-010` | `permission` | `CWE-918` | `warning` | JS / TS / Python / Go | 服务端出站 HTTP 请求直接使用请求参数中的 URL（SSRF） |
| `PY-003` | `xss` | `CWE-502` | `blocker` | Python | `pickle.load(s)`、缺少安全 Loader 的 `yaml.load`、缺少 `weights_only=True` 的 `torch.load` |
| `PY-004` | `deploy` | `CWE-295` | `warning` | Python | TLS 校验关闭（`verify=False`）与生产调试模式开启（`debug=True` / `DEBUG = True`） |
| `GO-001` | `xss` | `CWE-78` | `blocker` | Go | `exec.Command("sh", "-c", ...)` 命令拼接与 `template.HTML(...)` 未转义输出 |
| `GO-002` | `secret` | `CWE-295` | `blocker` | Go | `InsecureSkipVerify: true` 跳过 TLS 校验与 Go 源码硬编码高熵密钥 |

### 19.3 Go 语言静态解析与 `go.mod` 供应链

- `FileLanguage` 扩展 `'go'`，`Ecosystem` 扩展 `'Go'`，`fileFilter` 放行 `.go` 与 `go.mod`（`go.sum` 归入忽略锁文件）。
- `goAdapter`（`parser.go-static`）在 Worker 侧静态解析单行/块级 `import`、导出符号（首字母大写的 `func` / `type`）、HTTP 路由（`net/http`、`gin`、`echo`、`fiber`）与外部 HTTP 端点。
- 模块解析：读取 `go.mod` 的 `module <path>`，匹配前缀的导入解析到项目内 `.go` 文件；Go 标准库不记为第三方包；其余外部模块归入 `Go` 外部包节点并接入 OSV（`Go`）与 deps.dev（`go`）。

### 19.4 沙盒试修、实时复检与 TRAE 执行指令

- `FixPreview` 补充结构化确定性行补丁 `patch: { line, original, replacement }`；覆盖密钥占位、依赖升级/移除、相对 `base`、DOM 注入转文本、`target="_blank"` 补 `noopener noreferrer`、`javascript:` 链接拦截、`postMessage('*')` 收敛源、客户端 `process.env` 迁 `import.meta.env`、HTML 绝对资源路径转相对、`yaml.safe_load`、`verify=True`、`debug=False` 等确定性单行修复。
- 纯函数 `applyFixPreviews(files, previews, allowedPaths)` 严格校验补丁目标必须属于手术靶点白名单且原行逐字匹配；绝不触碰冻结文件，也不修改原始磁盘文件。
- 沙盒试修将内存修补后的 `SourceFile[]` 完整送回 Worker AST 解析 → 建图 → 规则扫描 → `captureHealth({ compare: true })` → `verifyRepair` 闭环，实时给出真实就绪分变化、冻结文件哈希核验与源码前后对比，并支持还原原始源码或下载修补后源码 ZIP。
- `buildTraePrompt(contract, scope, mode)` 生成面向 TRAE Builder / TRAE SOLO 的可直接粘贴执行指令（支持 `.trae/` 工作区模式与独立自包含粘贴模式），纳入契约交付区一键复制。

### 19.5 代码导读图谱（`onboarding`）与发射台交互闭环

- 纯函数 `buildOnboardingBrief(input)` 仅基于真实 AST、依赖图、路由/端点与规则结果生成项目导读：
  - `readingOrder`：最多 6 个优先阅读文件（按应用入口 → 核心枢纽 → 边界模块 → 高风险靶点确定性去重排序），附带可读理由与源码跳转入口。
  - `routes` / `endpoints`：汇总 JS / TS / Python / Go 解析出的全部 HTTP 路由与出站端点（带精确 `file:line`）。
  - `renderOnboardingMarkdown(brief)` 确定性输出 `ARCHITECTURE.md`，可直接作为阅读手册或 TRAE 项目上下文，零模型调用、零幻觉。
- 发射台每条 `risk` 检查项提供「去处理」直达对应筛选后的风险中心或架构循环视图；供应链处于未核验/离线状态时提供「重新核验」入口直接触发 `scanSupply`。

### 19.6 粘贴代码片段快检、内联修复预览与时间机器演化图

- 片段快检（`src/core/ingest/snippet.ts`）：支持用户直接粘贴任意 JS/TS/React、Vue、Python、Go、HTML 或 SQL 代码片段，自动识别语言并封装为单文件 `RawFile` 走与本地项目完全一致的 Worker AST、48 条规则、冲击波、TRAE 契约与沙盒试修闭环。
- 风险详情页（`RiskDetail.tsx`）在「证据与建议」页签内直接展示 `buildFixPreview` 生成的红绿行级最小修改 Diff 预览与「复制补丁 Diff」按钮。
- 风险中心顶部增设「勾选全部阻断」快捷按钮与严重度比例条；时间机器在 ≥ 2 条快照时绘制纯 SVG 光学演化趋势图（明确标明纵轴就绪分 0–100、钴蓝折线与阻断标记，点击节点可切换比对基线）；健康护照支持一键复制适合贴入 README 的 Markdown 结论摘要。


### 19.7 本地体验和恢复（0.2.1）

- 片段有独立来源与项目身份。首次输入先验证路径、后缀与文件大小。粘贴复检沿用原契约的目标路径。Worker 失败时未完成的结果不参与评分，草稿与先前成功分析的工作区可恢复。
- “下载补丁”按原文件的缩进、逐行换行符与末行状态输出统一差异。需人工决定的修复直接展示建议。健康护照的可复制摘要包含扫描时刻与供应链证据状态。
- 首页导览由用户显式开启。普通选择样本、本地导入、片段与文件深链接直接进入工作区。桌面启动脚本在本版便携 EXE 尚未生成时，可以从当前源码启动 Electron。
- `npm run build:standalone` 输出可直接打开的 `release/VibeLens.html`，包含四个样本、本地字体、开源许可及可离线运行的经典 Worker。单文件版以缓存或内置种子展示供应链证据。常规 Web/PWA 和桌面版仍可联网核验。用 `python scripts/check-standalone.py release/VibeLens.html` 在断网 Chromium 中检验每个样本的图谱和契约导出。

- 解析覆盖证据区分结构失败、部分恢复及仅文本检查。语法错误片段留在编辑器。混合工程保留可用的依赖边，发布判断和护照提示解析范围不完整。复检时，原来存在的静态风险若因所在文件解析失败或部分恢复而无法复核，会列入待补证据。旧快照按其实际记录展示。

### 19.8 依赖结构矩阵、TRAE 上下文手术包与耦合象限（0.2.1 旗舰演进）

- **依赖结构矩阵（`src/core/graph/matrix.ts`）**：纯函数 `buildDependencyMatrix(graph, findings, limit)` 按 `LAYER_ORDER`（`ui → logic → data → external`）与风险/环/扇入确定性排序文件节点（默认展示前 28 个核心文件并标注隐藏数），将全部内部文件依赖边分类为 `forward`（正向分层）、`same`（同层调用）、`reverse`（逆向跨层）与 `cycle`（同一强连通分量内的循环边），输出整仓真实的「分层纯净度（%）」与「耦合密度（%）」。架构探索页支持在「拓扑图谱」与「依赖矩阵」之间切换，点击矩阵单元可直接查看导入源码行或进入「推演断开此边」。
- **TRAE 上下文手术包（`src/core/compiler/contextCapsule.ts`）**：纯函数 `compileContextCapsule(input)` 面向任意选中文件（无缺陷时亦可用），基于真实 AST、冲击波与冻结白名单生成面向 TRAE Builder / SOLO 的最小上下文 Markdown：仅包含目标文件源码（可选）、上游调用方的精确 `import` 与符号使用行、下游被依赖文件的导出接口骨架与外部依赖版本、以及只读冻结护栏与优先拆环提示。内置确定性中英混合 Token 估算器，量化展示「全仓 Token → 手术包 Token」及压缩比例。
- **技术栈构成与耦合象限（`src/core/health/composition.ts`）**：纯函数 `computeStackComposition` 按语言统计文件数、代码行与占比，在项目总览顶部以等比例刻度条展示；`buildCouplingPoints` 计算全部文件节点的扇入、扇出、LOC 与最严重风险，支持总览「风险分布」在「分层方块」与「耦合象限」散点图间切换，并在风险中心集成实时「修复收益预演条」（显式标注「预演」，复用 `projectFixImpact`，不写入快照历史）。

### 19.9 内置修复智能体、可视化护栏修复与多模型供应商配置

- **通用模型供应商配置（`src/core/agent/providers.ts` + `src/core/providers/agentClient.ts`）**：
  - 设置页新增「模型供应商」分类，内置 12 组主流预设（DeepSeek、豆包 / 火山方舟、通义千问 DashScope、硅基流动 SiliconFlow、智谱 GLM、Kimi / Moonshot、Google Gemini、OpenAI、Anthropic Claude、OpenRouter、Ollama 私有部署、自定义兼容接口），支持 OpenAI 兼容协议与原生 Anthropic `/v1/messages` 双协议，并兼容推理模型的 `reasoning_content`。
  - 端点路径智能规范化（自动兼容根地址、`/v1`、`/v1beta/openai` 或完整 `/chat/completions` 路径，不重复拼接）；连接策略支持 `auto`（优先同源 `/api/agent-chat` 中继解决浏览器 CORS，静态部署自动降级直连）、`proxy`（强制同源中继）与 `direct`（浏览器直连），并提供实时连通性测试与延迟读数。
  - API 密钥默认仅驻留当前会话内存（`sessionStorage`），用户显式开启「记住密钥」时才持久化；任何密钥绝不进入代码仓库或构建产物。
- **内置多角色修复智能体与可视化修复闭环（`src/core/agent/personas.ts` + `src/core/agent/patchEngine.ts`）**：
  - 修复工作台内置四类角色智能体：「安全手术官」、「架构解耦师」、「全栈护航师」、「契约核验官」，未配置外部模型时自动以真实 AST 引擎、确定性补丁、拆环推演与冲击波数据驱动对话，零断层。
  - **护栏越界防火墙**：所有来自外部大模型、确定性引擎或用户微调的补丁在应用前均经纯函数三重校验——① 手术靶点 / 冻结白名单越界拦截；② ±6 行容错精确行匹配；③ 补丁内容二次安全快检（阻止补丁反向引入 `eval`、`innerHTML`、`verify=False` 等新风险）。
  - **可视化修复应用与实时复扫**：每条建议以红绿行级 Diff 卡片与守界徽章呈现，支持逐项勾选应用至工作区内存沙盒并触发完整 Worker AST + 48 规则 + FNV-1a 冻结哈希复扫，支持无损回滚与导出修补后源码 ZIP。
  - **旗舰级双栏智能体工作台（`src/core/agent/workbench.ts`）**：修复工作台默认采用对标顶级编码 Agent 的双栏 IDE 布局——左栏为「对话与真实工具调用轨迹（`inspect_ast_graph` / `trace_blast_radius` / `invoke_model` / `guardrail_firewall` / `verify_rescan`）+ 底部悬浮指令台（支持 `/` 斜杠命令自动补全、输入 `@` 行内文件联想挂载、三态执行模式 `审慎规划 / 审阅应用 / 沙盒自修`、`AbortController` 实时中断与会话 Markdown 审计报告导出）」；右栏为「深石墨可视化 Diff 与护栏审查工作台」，支持 **统一视图 / 双栏分屏（Side-by-Side）** 切换、**字符级行内差异高亮（`computeInlineDiffSegments`）**、**单补丁实时微调与护栏即时复检**、单补丁批准/复制、实时就绪分跃迁监控与导出标准多文件 `.patch`。
  - 确定性补丁覆盖补充 Vue SFC `v-html` → `v-text` 受控文本替换；项目总览「首要关注」与风险详情页均提供直达「智能体修复」闭环入口。

### 19.10 多维工程生态与可交互护栏证明（并行创新升级）

- **SARIF 2.1.0 标准安全导出（`src/core/health/sarif.ts`）**：纯函数 `buildSarifReport` 将确定性审计结果编译为兼容 OASIS SARIF 2.1.0 与 GitHub Code Scanning / VS Code SARIF Viewer 的标准 JSON（含规则目录、CWE 标签、`error/warning/note` 级别映射与稳定指纹，绝不泄露 `scope.literal` 明文密钥），在健康护照浮层提供一键导出。
- **确定性 Mermaid 架构图导出与 DSM 违规边筛选（`src/core/graph/mermaid.ts` + `DependencyMatrixView.tsx`）**：纯函数 `renderMermaidGraph` 按四层 `subgraph` 编译真实 AST 依赖图为可粘贴至 Markdown / 飞书 / GitHub 的 `flowchart LR` 源码（含阻断/警示样式与循环边标注，大仓自动裁剪至核心子图 ≤48 节点）；依赖结构矩阵（DSM）支持按「全部边 / 仅逆向与循环 / 仅循环」即时过滤，并提供「复制 Mermaid」入口。
- **多智能体协同分工读数与护栏防火墙实时压测（`src/core/agent/handoff.ts`）**：纯函数 `buildAgentHandoffPlan` 基于真实 AST、循环分量与规则结果计算四类角色智能体的待处理任务计数（显示在角色 HUD 药丸上）；`buildGuardrailStressProbe` 面向当前项目的真实冻结白名单文件构造只读拦截演练补丁（不修改任何源码），在右侧 Diff 工作台与 `/probe` 斜杠命令中实时验证护栏拦截（`blocked-frozen` / `blocked-unsafe`）并记录工具轨迹。
- **多目标编码智能体上下文手术包与 Token 拆解（`src/core/compiler/contextCapsule.ts`）**：扩展 `targetFormat` 支持 `trae`（TRAE Builder/SOLO）、`claude`（Claude Code XML 结构标签）与 `codex`（OpenAI Codex / Kimi Code 最小补丁协议），并输出 `tokenBreakdown`（目标源码 / 上游契约 / 下游骨架 / 护栏指令分项占比），在手术包浮层以四段光学刻度条直观呈现。

### 19.11 发布候选收官契约（1.0.0-rc.1）

- **版本单一事实源**：`package.json`、`package-lock.json`、设置页版本回退值、SARIF `tool.driver.version` 统一为 `1.0.0-rc.1`；桌面启动脚本优先匹配 `release/VibeLens-1.0.0-rc.1-portable.exe`，未打包时回退既有 0.2.1 便携 EXE。
- **SARIF 2.1.0 合规收口**：`tool.driver.informationUri` 指向真实仓库 `https://github.com/abzzyyxcpht/vibelens`；`artifactLocation.uri` 按 POSIX 分段 `encodeURIComponent`（空格、`#`、`?`、中文路径不再产生非法 URI）。空项目导出仍生成合法 `rules/results` 空数组。验收方式为下载官方 SARIF 2.1.0 JSON Schema 后用 ajv 编译校验两个内置样本与空项目报告，全部通过。
- **Mermaid 转义与裁剪透明**：标签依次转义 `& < > "` 与换行；`MermaidGraphResult` 新增 `totalFileCount` / `totalEdgeCount`，裁剪时在 `flowchart LR` 后插入 `%% 已裁剪：展示 X / Y 个文件节点…非完整架构` 注释，复制提示同步标注裁剪比例，禁止让用户把核心风险子图误认为完整架构。
- **Claude XML 上下文包注入防护**：动态文本统一经 `redactSecrets` 脱敏后再 `escapeXmlText`（`& < >`），标签属性使用 `escapeXmlAttr`；`<target_source>` 等结构标签只由渲染器闭合，源码内的伪闭合标签会转义为文本。
- **Token 口径**：`tokenBreakdown` 与总包 Token 均为本地确定性估算（ASCII ≈4 字符/token，非 ASCII ≈1.5 字符/token），界面显式标注「非模型实际计量」，实际消耗以模型返回 usage 为准。
- **多智能体与护栏表述真实性**：角色 HUD 计数来自真实 findings / SCC / 冻结白名单，界面注明「为待办规划，非 AI 已自动执行」；护栏压测提示按真实 `blocked-frozen` / `blocked-unsafe` / 放行数量统计，禁止硬编码「全部拦截」。探针为只读构造，不写入任何源码或工作区。
- **参赛材料目录**：`docs/submission/` 承载产品简介、个人介绍模板、功能总览、用户路径、演示脚本、录制清单、TRAE 证明清单、截图清单与发布清单；个人信息与 Session ID 保留显式占位符，不虚构。
- **本轮验证基线**：`npx tsc --noEmit` 0 错误；`npm test` 35 个测试文件 / 201 条测试通过；`npm run build` 成功；`npm run audit:samples` 与 `npm run audit:self` 通过（自检 188 文件、0 阻断、就绪分 100）；官方 Schema 校验 SARIF 通过；本地预览实测首屏、样本加载、风险详情、上下文包、SARIF 导出与双主题均可用，控制台零 error。
- **外部接口探针归位**：原 `src/components/EndpointProbe.tsx` 内的网络请求迁至 `src/core/providers/endpointProbe.ts`（`probeEndpoint`），组件只管理 UI 状态，符合「第三方网络请求只允许出现在接入与 providers 层」的分层约束；探针仅由用户点击触发、单次 GET、不携带源码与凭证，并对 2xx / 非 2xx / 缺 CORS / 不可达四种结果给出确定性判定。



