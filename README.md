<p align="center">
  <img src="public/logo.svg" width="76" height="76" alt="码镜 VibeLens 光学镜片标记" />
</p>

# 码镜 VibeLens

> 在线体验（GitHub Pages 免费托管，零 Key 端侧运行）：https://abzzyyxcpht.github.io/vibelens/  
> 开源仓库：https://github.com/abzzyyxcpht/vibelens

端侧代码架构透视、缺陷锚定与 TRAE 修复契约编译工作台。面向 Vibe Coder：接入源码后，用真实 AST 图谱回答三个问题——问题在哪、改动会波及谁、如何让 TRAE 安全地改。

Layer 0（架构透视、规则审计、冲击波、契约编译、健康护照、蓝图导出）零 Key、零付费、断网可用；语义深诊为可选增强，Key 只存在于服务端。

![码镜 VibeLens 光学落地页](docs/screenshots/flagship-delivery/landing.png)

<p align="center">
  <img src="docs/screenshots/flagship-delivery/repair-agent.png" width="49%" alt="修复工作台：双栏编码智能体 IDE、真实工具轨迹与深石墨分屏 Diff" />
  <img src="docs/screenshots/flagship-delivery/settings-model.png" width="49%" alt="设置页：12 家多模型供应商与双协议兼容配置" />
  <img src="docs/screenshots/flagship-delivery/overview.png" width="49%" alt="项目总览：技术栈构成、健康光圈与优先拆环建议" />
  <img src="docs/screenshots/flagship-delivery/dsm-matrix.png" width="49%" alt="依赖结构矩阵 DSM：分层纯净度与循环依赖块透视" />
  <img src="docs/screenshots/flagship-delivery/context-capsule.png" width="49%" alt="TRAE 上下文手术包：AST 切片与 Token 压缩统计" />
  <img src="docs/screenshots/flagship-delivery/overview-quadrant.png" width="49%" alt="模块耦合 × 风险光学象限散点图" />
  <img src="docs/screenshots/flagship-delivery/ai-research-architecture.png" width="49%" alt="Python AI 与 Go 网关全栈架构图" />
  <img src="docs/screenshots/flagship-delivery/overview-dark.png" width="49%" alt="Darkroom 深色主题" />
</p>

## 本地运行

```bash
npm ci
npm run dev          # http://localhost:5173
npm test             # 单元测试
npm run audit:samples # 四个内置样本的真实数值基线
npm run audit:self   # 用码镜自身规则扫描 src/（0 阻断、就绪分 ≥95 才通过）
npm run build        # 产物在 dist/，base: './'，可静态托管到子路径
npm run preview
```

不想敲命令：Windows 双击根目录 `启动码镜.cmd`；macOS / Linux 运行 `./start-vibelens.sh`。脚本会自动安装依赖、构建并打开 `http://localhost:4173`。

## 离线快速体验

运行 `npm run build:standalone` 后，双击 `release/VibeLens.html` 即可在 Chromium 浏览器打开当前版本。此 HTML 自带解析 Worker、本地字体和四个样本，首次打开即可断网分析、查看源码和导出修复契约。单文件版的供应链证据来自本地缓存和内置数据，联网核验或可选语义代理请使用常规 Web 或桌面版。

从首页选择「粘贴代码片段」，可以用自己的代码快速检查。路径无效、大小超限、片段存在解析错误或 Worker 失败时保留草稿。多文件项目会保留已解析的依赖图，总览和健康护照注明失败、部分恢复与仅文本检查的范围。对已编译的片段契约，修复工作台提供专门的片段复检入口，沿用原来的修改边界。在风险详情可下载保留原文件换行的补丁。在时间机器可用键盘选择历史快照，健康护照导出会标明供应链证据状态。

本轮 35 组 / 201 条单元测试通过，四个样本全部通过审计，自身代码以 48 条规则自检 100 / 100（0 阻断、0 警示）。运行时像素级对比度复核覆盖桌面 `1440px` 与移动端 `375px`、Gallery / Darkroom 两套主题共 112 个界面状态（含双栏编码智能体 IDE、护栏压测、多格式上下文手术包、SARIF 2.1.0、12 家模型供应商、依赖矩阵与耦合象限），全部 0 报错、0 溢出、0 对比度违例。[0.2.1 实机截图](docs/screenshots/flagship-delivery/product-0.2.1.jpg) · [可读性与布局验收记录](docs/screenshots/flagship-delivery/runtime-0.2.1.json)

## Windows 桌面版

- 源码版为 1.0.0-rc.1。运行 `启动码镜桌面版.cmd` 可优先打开本版便携 EXE；尚未打包时会回退到 `release/` 中已有的 0.2.1 便携 EXE，再否则从当前源码启动 Electron。
- 在 TRAE 的项目终端执行 `npm ci`，然后执行 `npm run desktop:dist`，会在 `release/` 生成同版本的 Windows x64 便携版及安装版。仅生成便携版时用 `npm run desktop:pack`。
- 桌面能力：原生目录选择即绑定；递归文件监听（360ms 去抖）后增量重解析，只重算变更文件；暂停 / 恢复监听；修复契约可预览、覆盖或合并写入项目 `.trae/` 目录。
- 标题栏与窗口：一体化 60px 标题栏，品牌 / 项目面包屑 / 命令与操作 / 窗口键分区；46×32px 原生风格最小化、最大化、关闭按钮，最大化时切换还原图标，双击空白标题栏最大化或还原，拖拽区与 `no-drag` 控件分离。
- 设置：顶栏「更多 → 设置」或命令面板打开；可切换 Gallery / Darkroom、完整 / 精简动效、舒适 / 紧凑密度，并查看本地项目监听状态与版本。
- 安全模型：`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`；渲染层只通过 preload 白名单 IPC 访问文件系统；`vibelens://` 自定义安全协议加载静态资源（保留 Web Worker）；路径穿越拒绝；写操作仅允许 `.trae/` 且限制单文件与总量；不开启远程模块。
- 说明：EXE 未做代码签名，首次运行 Windows SmartScreen 需点击「更多信息 → 仍要运行」。桌面端当前只验证 Windows x64。

首页点击「跟随样本导览」可查看从 AST 解析、缺陷定位到契约编译和健康护照的操作过程。直接打开项目、片段或文件深链接时，工作区会定位到所选内容。

自检忽略机制在 `scripts/self-audit.config.json`：只允许「内置样本目录」与「规则定义自身的模式字面量」两类条目，每条必须写理由，且禁止忽略 `core / components / state / lib` 整体。

## 功能边界

- 接入：文件夹、ZIP、公开 GitHub 仓库、四个内置真实样本（含 Python AI + Go 网关科研后端样本）；上限 400 文件 / 单文件 320 KB / 总量 12 MB / ZIP 24 MB。支持 `?repo=owner/name`、`#repo=owner/name` 预填 GitHub 接入表单（点击「读取」后才发起请求），项目胶囊菜单可复制分享链接。
- 分析：Worker 侧 AST；四层架构 `ui / logic / data / external`；拓扑图谱与**依赖结构矩阵（DSM）**双视图（计算整仓分层纯净度、逆向跨层边、循环依赖块与耦合密度，支持「全部边 / 逆向与循环 / 仅循环」即时筛选，点击矩阵单元直达导入行、推演断开或一键**复制确定性 Mermaid 架构图**）；Tarjan SCC 与最小影响拆环建议；反向 8 层 / 正向 3 层冲击波；手术靶点与冻结白名单。
- 耦合与构成：总览顶部展示等比例技术栈代码构成条；风险分布支持在「分层方块」与「耦合象限（扇入 × 扇出 × 代码行 × 风险）」之间切换；风险中心勾选风险时即时展示「修复收益预演条」（显式标注预演，不写入历史快照）。
- 双栏编码智能体 IDE 与多供应商兼容：修复工作台采用对标 Claude Code / Codex / Kimi Code 的双栏 IDE 架构——左栏内置四类角色智能体（安全手术官 / 架构解耦师 / 全栈护航师 / 契约核验官，角色药丸实时显示基于真实 AST/审计结果的待处理任务计数）、真实折叠工具调用轨迹（`inspect_ast_graph` / `trace_blast_radius` / `invoke_model` / `guardrail_firewall` / `guardrail_stress_test` / `verify_rescan`）、会话 Markdown 审计记录导出与底部悬浮指令台（`/` 斜杠命令补全含 `/probe` `/clear`、输入框 `@` 行内文件联想挂载与 Token 压缩估算、`Plan / Review / Auto` 三态执行模式及实时中断）；右栏提供深石墨**双栏对照（Split）/ 统一视图（Unified）**代码 Diff 工作台、**词法级行内差异高亮**、**单补丁实时微调与护栏防火墙即时复检**、**零改码护栏压测验证**、单卡批准与复制、标准 `.patch` 导出及一键沙盒应用与实时 AST 复扫。总览「首要关注」与风险详情页均支持直达智能体修复。设置页「模型供应商」内置 12 家主流预设（DeepSeek、豆包 / 火山方舟、通义千问 DashScope、硅基流动、智谱 GLM、Kimi、Google Gemini、OpenAI、Anthropic Claude、OpenRouter、Ollama 与自定义兼容接口），兼容 OpenAI / Anthropic 双协议、同源中继 `/api/agent-chat` 与直连模式，未配置模型时自动无缝运行内置确定性修复引擎。
- 多目标 AI 上下文手术包：对任意文件（含零缺陷模块）按真实 AST 切片生成最小上下文 Markdown，支持一键切换 **TRAE SOLO** / **Claude Code（XML 标签）** / **Codex · Kimi** 三套输出格式，以四段光学刻度条拆解目标源码、上游契约、下游骨架与冻结护栏的确定性 Token 占比及压缩比例，并自动脱敏密钥字面量。
- 多栈：JS / TS / JSX / TSX、Vue SFC（script / template / style 拆分，`v-html` 与样式规则命中）、Python（import / from import、FastAPI / Flask 路由、硬编码密钥、eval / exec / subprocess、pickle / yaml.load / torch.load 反序列化、verify=False 与 debug=True）、Go（单行 / 块级 import、`go.mod` 模块解析与供应链、HTTP 路由与端点、`exec.Command` / `template.HTML` / `InsecureSkipVerify`）、tsconfig / jsconfig `compilerOptions.paths` 别名。
- 大仓库：文件数 > 35 默认「风险子图」，工具栏可切「全量蓝图」；子图 = 风险文件 + 高耦合核心 + 入口 + 1 跳邻接，最多 48 个文件，确定性裁剪。
- 规则：48 条确定性规则（含 SQL 注入、路径穿越、SSRF、Python / Go 专项安全、WCAG 2.2 AA 真实色值对比度）；预设「全栈默认 / 交卷 10 秒核验 / 仅安全」；支持导入 `vibelens.rulepack/1` 自定义规则包（单包 ≤50 条，声明式正则）。
- 闭环：缺陷抽屉显示「修复预演」；总览提供「代码导读与接口清册」（自动排出 6 个优先阅读文件、汇总 HTTP 路由与外部端点，支持一键复制或导出 `ARCHITECTURE.md`）；发射台支持从风险检查项直达对应风险筛选与供应链重新核验；契约页提供「复制 TRAE 指令」（工作区 `.trae/` 模式与自包含粘贴模式）、「最小修改 Diff」与「沙盒试修并复检」（仅在内存手术靶点应用确定性补丁并走完整 AST + 冻结哈希复扫闭环，支持源码前后对照、下载修补后源码 ZIP 或无损还原）；外部 HTTP 端点提供「现场探测可达性」。
- 工作区导航包括总览、架构、风险、源码、修复、时间机器和发射台。通过全局命令面板可打开文件原文、定位架构模块或查阅具体规则。
- 时间机器：每次扫描写入健康快照（IndexedDB，去重、上限 60 条），可选任意两次快照对比就绪分、阻断、风险包与图层变化。
- 发射台：七项上线检查（安全 / 供应链 / 部署 / 架构 / 视觉 / 移动端 / 功能）按真实规则结果显示通过、风险或未检查，不伪造通过状态。
- 桌面实时哨兵：绑定本地项目后监听文件变化，顶栏显示「监听中 / 已暂停」；变更只重解析受影响文件并保留当前选择。
- 供应链：OSV.dev / deps.dev / npm Registry 免费接口，6 并发、8s 超时、IndexedDB 24h 缓存，失败静默降级并给出离线兜底。
- 复检：每次扫描写入本地健康快照，修复后重新接入同一项目自动显示就绪分变化、阻断清零与风险包移除。
- 交付：TRAE 三件套修复契约 ZIP、上线健康护照（PNG 2x / Markdown / **OASIS SARIF 2.1.0 安全报告**，兼容 GitHub Code Scanning 与 VS Code SARIF 查看器）、纯净架构蓝图（SVG / PNG 2x / **Mermaid 流程图**）。
- 机器可读契约：`public/llms.txt` 描述能力边界、规则包格式与契约输出规范。
- GitHub 接入只读公开仓库；未认证 API 限额 60 次/小时，限额耗尽会明确提示「改用 ZIP / 本地文件夹」，批量拉取失败过多时中止，不生成失真的依赖图。

详细契约、评分口径与验证基线见 [docs/SPEC.md](docs/SPEC.md)。

## 语义深诊部署（可选）

前端只调用同源 `/api/deep-audit`，不会读取或回显 Key。服务端把 Key 通过环境变量注入，并转发由本机生成的结构元数据摘要至 OpenAI 兼容接口。

服务端变量：

| 变量 | 必填 | 说明 |
|---|---|---|
| `DEEP_AUDIT_API_KEY` | 是 | 豆包 / DeepSeek 等服务端密钥，禁止进入前端构建产物 |
| `DEEP_AUDIT_BASE_URL` | 否 | OpenAI 兼容 Base URL，默认 `https://api.deepseek.com/v1` |
| `DEEP_AUDIT_MODEL` | 否 | 模型名，默认 `deepseek-chat`；豆包示例 `doubao-seed-1-6-250615` |
| `DEEP_AUDIT_TIMEOUT_MS` | 否 | 上游超时，默认 `45000` |

### 本地开发

Vite dev 已内置 `server/deepAuditHandler.ts` 中间件。在项目根目录新建 `.env.local`（已被 `.gitignore` 忽略）：

```bash
DEEP_AUDIT_API_KEY=sk-your-server-side-key
DEEP_AUDIT_BASE_URL=https://api.deepseek.com/v1
DEEP_AUDIT_MODEL=deepseek-chat
```

重启 `npm run dev` 后，顶栏「语义深诊」即可用；未配置 Key 时按钮会自动降级为确定性引擎提示。

### Vercel

入口已提供 `api/deep-audit.ts`（Web `Request/Response`）。在 Project Settings → Environment Variables 添加上述变量，重新部署即可。不要把变量写成 `VITE_` 前缀——那会被打包进前端。

### EdgeOne Pages

入口已提供 `functions/api/deep-audit.ts`，部署时在「环境变量」中添加同名变量。构建命令 `npm run build`，输出目录 `dist`。

## 视觉与交互

- 视觉方向 「镜台」：暖纸 `#F4F3EE`、墨黑 `#15171A`、钴蓝 `#1F4AE0`、铜色校准标记；浅色仪器外壳 + 深石墨观察窗，用编辑式大标题、开放分栏与精密刻度替代通用白卡片仪表盘。
- 品牌标记「折光界面」：镜筒环 + 45° 折光界面 + 钴蓝焦点；实心的一半代表被照亮的代码结构，留白的一半代表尚未被看见的部分，蓝色焦点是修改锚点。单色版本同样成立，16px 仍可识别。矢量源文件在 [public/brand](public/brand)，完整规范见 [品牌板](docs/brand/brand-board.svg)。
- 首页提供本地文件夹与 ZIP 导入、四个可运行的样本和最近项目。品牌镜组使用本地矢量图形。
- 总览将五维就绪度与首要风险并列，展示排序证据、修复范围和风险分布。风险中心提供按文件分组的队列，可从同一条发现进入源码或架构。[风险中心实图](docs/screenshots/flagship-delivery/risk-inbox.png)
- 根因簇：把同一文件、同一规则族、同一 SCC、影响面重叠（Blast Radius Jaccard ≥ 0.5）的风险聚合，提示「这是同一根因，不要逐条打补丁」；点击簇内第一条风险直接进入证据详情。
- 工作台：浅色工具条与抽屉 + 恒定深石墨架构观察窗；节点、依赖边、SCC 与冲击波在深色窗内保持高对比，1px 仪器边框与轻阴影只用于真正的浮层。
- 架构推演沙盘：在架构页选择文件节点后，可模拟「移除模块 / 隔离文件 / 调整层级 / 断开依赖」，基于真实图谱计算受影响文件、断裂导入、环分量变化与风险传播路径；结果带「模拟推演」标记，不写回健康分、扫描结果或历史快照（见 [截图](docs/screenshots/simulation.png)）。
- 修复工作台并排呈现契约原文和修改边界，导出前执行七项质量检查。再次导入同项目后可检查风险变化、冻结文件和复检证据。[修复工作台实图](docs/screenshots/flagship-delivery/repair.png)
- 排版：自托管 Geist / Geist Mono（SIL OFL 1.1，构建期哈希），中文回退 Noto Sans SC / MiSans / PingFang / Microsoft YaHei；正文 13.5px / 行高 1.6，工作区标题 32px，路径 / 行号 / 版本 / 风险编号统一等宽与 tabular-nums。
- 信息减法：删除装饰性英文栏目名、重复的中英文标签、导航与架构层编号、落地页 VOL/EDITION 与无意义序号；分区标签统一为中文短标签，状态栏从 9 格收为 5 格 + 「详情」浮层，设置入口收进左侧导航底部。
- 双主题：Gallery 暖纸浅色与 Darkroom 低照度深色，顶栏或设置切换并记忆；设置页支持完整 / 精简动效与舒适 / 紧凑密度，并可一键重置外观与视图。
- 设置：按「外观 / 字体与显示 / 工作区 / 分析与隐私 / 快捷键 / 关于」分类；代码字号可切换 12 / 13 / 14px，只影响源码显微镜、Diff 与契约预览；隐私页逐项标明离线可用、需要网络或可选 AI 增强。
- 图标与控件：导航、窗口按钮、主题、复制、关闭均使用同一线宽的 SVG；窗口按钮采用 46×32px、无外框、关闭键红色悬停的原生 Windows 布局，最大化状态会切换为还原图标。
- 交互：`Ctrl/Cmd + K` 命令面板支持按文件路径、缺陷、模块、规则 ID、CWE 与命令名称搜索；结果分组、方向键选择、Enter 执行、Esc 关闭。可拖拽架构分栏（340–640px，方向键可调，双击复位）、源码行号高亮与一键复制修复上下文；支持 `R` 重置画布、`1 / 2 / 3 / 4` 切换样本、`Esc` 关闭浮层。
- 便利性：记住上次工作区；缺陷路径与行号可一键复制；健康分下方直接展示五维权重与阻断封顶规则；风险等级、循环、风险包、架构层均有通俗解释；风险详情、时间机器与修复工作室都有真实数据驱动的空状态，不做空白面板。
- 响应式：1920 / 1440 / 1280 / 375 四档实测无横向溢出；超宽屏内容收束到 1600px，1280×720 自动收紧镜片与标题高度；≤820px 切换单列、横向导航与底部面板切换器，375px 架构图四层全图可见、修复流水线纵向排列。
- 自检：`npm run audit:self` 以 48 条规则扫描 `src/`，当前 0 阻断、0 警告、就绪分 100。

## 已知边界

- 命令面板的搜索范围是已加载项目的文件路径、缺陷、模块、规则与命令元数据，不做源码全文索引；源码内容检索仍通过风险列表与源码显微镜完成。
- 发射台的「移动端」与「供应链」检查在没有真实证据时显示「未检查」，不会伪造成通过；桌面端 x64 已实测，macOS / Linux 未打包验证。
- 语义深诊需要服务端配置 Key；未配置时明确降级为确定性引擎，不发起请求。
- 供应链核验需要网络；断网时显示离线兜底，就绪分不依赖外部接口。
- 桌面 EXE 未签名；安装包与便携版首次运行可能触发 SmartScreen 提示。

## 隐私

用户源码只在浏览器内解析，不上传到任何端点；GitHub 接入仅读取公开仓库；供应链只发送包名与版本；手动启动语义深诊时，仅发送项目名、文件路径、层级统计、调用类型与规则位置，源码、代码摘录和字面量留在本机。

[0.2.0 历史交互与验收记录](docs/flagship-workspace.md) · [已有作品帖、路演脚本与问答草稿](docs/competition-submission.md) · [决赛路演 PPTX](docs/vibelens-defense-deck.pptx)
