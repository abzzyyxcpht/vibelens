# 码镜 VibeLens — TRAE AI 全国大学生创造力大赛参赛交付包

> 本文档面向 **TRAE AI 全国大学生创造力大赛**（初赛作品帖提交 + 决赛线下 3 分钟路演与答辩），所有性能、规则、测试与样本数据均来自本仓库实测结果。

---

## 一、赛道定位与评分维度对齐

- **推荐赛道**：**学习科研赛道**（“造个学习好帮手”——帮助高校学生与科研开发者看懂、审计并安全修改 AI 生成的代码项目，跨越 Vibe Coding 的“黑盒悬崖”）。
- **评委视角对标表**：

| 评审维度 | 初赛 / 决赛权重 | 码镜 VibeLens 的核心得分点（实测证据） |
|---|---|---|
| **应用价值** | 30% / 30% | 切中每一位 TRAE / AI 编程用户的第一痛点：**看懂 AI 写出的代码结构 + 改一处不改崩全局 + 交卷/上线前挡住致命隐患**。零 API Key、断网可用，支持本地文件夹 / ZIP / 公开 GitHub 仓库 / Windows 桌面实时监听；覆盖 JS/TS、React、Vue SFC、Python（FastAPI/PyTorch）与 Go 全栈。 |
| **创新性** | 30% / 20% | 首创 **「双视图光学透视（拓扑 + DSM 依赖矩阵）→ 冲击波与拆环推演 → TRAE 上下文手术包（Token 压缩）→ TRAE SOLO 修复契约 → 沙盒试修与冻结哈希复检」** 全生命周期确定性闭环。即使项目零缺陷也能为任意模块生成带只读护栏的精简上下文包，真正融入 TRAE 日常开发。 |
| **技术实现** | 20% / 20% | 纯端侧 Web Worker Babel AST + Vue/Python/Go 静态解析；Tarjan SCC、依赖结构矩阵（分层纯净度 / 耦合密度 / 违规筛选）与反事实图推演（`simulateChange`）；48 条高置信确定性规则 + WCAG 2.2 AA 真实色值对比度；**双栏编码智能体 IDE（四角色实时分工计数、真实工具调用轨迹、`/` 斜杠命令含 `/probe` 护栏压测、输入 `@` 行内联想、`Plan / Review / Auto` 三态模式、深石墨 Split/Unified 词法 Diff + 实时微调复检 + 审计记录与 `.patch` 导出）+ 12 家双协议模型供应商 + 多目标上下文手术包（TRAE/Claude/Codex）+ OASIS SARIF 2.1.0 & Mermaid 确定性导出**；**35 组 / 201 条单元测试全通过**；自身代码以 48 条规则自检 **100 / 100（0 阻断 0 警示）**；支持 **单文件离线 HTML（`release/VibeLens.html`）** 与 Electron 安全沙盒桌面实时哨兵。 |
| **交互体验及审美** | 20% / 20% | 原创「镜台」光学仪器 × 编辑部视觉系统（Gallery 暖纸 + Darkroom 暗室双主题、自托管 Geist/Geist Mono 字体、折光镜片品牌系统、双栏编码智能体 IDE 与深石墨光学分屏 Diff 观测面、技术栈构成刻度条、耦合象限散点图、侧边栏动态计数与实时修复收益预演条）；Playwright 像素级验证 `1440 / 375` × 双主题共 **112 个界面状态 0 横向溢出、0 对比度违例、0 页面报错**；`Ctrl/⌘+K` 命令面板、右键菜单、和弦快捷键与粘贴片段快检。 |
| **展示与表达** | — / 10% | 内置 4 个真实多文件样本（含「科研实验 · AI 推理与 Go 网关」），打开即走完 60 秒完整闭环；在浏览器内点击「沙盒试修并复检」即可现场看到真实 AST 重扫、阻断骤降、冻结文件 0 改动与源码红绿对照，不依赖外网与现场 API 稳定性。 |

---

## 二、官方社区作品帖正文（可直接复制发布）

> 发布位置：TRAE 官方中文社区「TRAE 大学生创造力大赛专区」  
> 建议标题：**【学习科研赛道】码镜 VibeLens：给 TRAE 装上架构透视仪与“手术护栏”——端侧代码透视、拆环推演与可复检修复契约工作台**

### 1. 为什么做「码镜 VibeLens」？

在课程大作业、科研实验和比赛项目里，大家用 TRAE 写代码越来越快，但几乎所有人都会撞上一堵相同的墙——**Vibe Coding 悬崖**：

1. **看不懂结构**：AI 几轮对话生成了二三十个文件，入口在哪、谁依赖谁、哪里藏着循环引用，全是一团黑盒。
2. **一改就崩全局**：让 AI 修一个小 Bug，结果顺手改坏了 3 个原本跑通的模块，只能反复回滚。
3. **交卷 / 上线前踩雷**：前端漏出 `service_role` 密钥、Python 科研脚本裸跑 `torch.load` / `yaml.load` 反序列化与 SQL 拼接、静态托管白屏、依赖里混进 AI 编造的“幻觉包（Slopsquatting）”。

现有的代码审查工具要么是“再开一个聊天框让大模型泛泛而谈”，要么需要复杂的云端配置。我用 TRAE 从零构建了 **码镜 VibeLens**——一个**零 API Key、断网可用、源码不离开本机**的工程透视与 TRAE 修复契约工作台，只专注把三件事算清楚、画明白、验扎实：

- **问题在哪**：真实端侧 AST + 48 条确定性规则，把缺陷锁到具体文件、行号、CWE 与脱敏证据。
- **改动会波及谁**：四层架构图 + 反向 8 层 / 正向 3 层冲击波 + 反事实架构推演沙盘，算出允许改动的「手术靶点」与严禁触碰的「冻结白名单」，并对循环依赖给出最小影响拆环边。
- **如何让 TRAE 安全地改并验证结果**：把缺陷与边界编译成 TRAE 原生可执行的修复契约（`.trae/specs/vibe-fix-spec.md` + `.trae/rules/vibe-guard.md`）与可直接粘贴的 TRAE 执行指令；修复后重新扫描即可逐文件核对 FNV-1a 冻结哈希与就绪分变化，还支持在浏览器内「沙盒试修并复检」。

### 2. 核心功能亮点

- **端侧多栈解析，源码不出本机**：Web Worker 内运行 Babel AST（JS/TS/JSX/TSX）及 Vue SFC、Python（FastAPI/Flask/PyTorch）、Go（`go.mod` 模块解析）静态解析器，自动识别 `tsconfig.json` 路径别名与四层架构（UI 门面 / 业务逻辑 / 数据存储 / 外部连接）。
- **双栏编码智能体 IDE × 护栏压测证明 × 12 家模型供应商配置**：修复工作台对标顶级编码智能体打造双栏 IDE 布局——左栏提供四角色切换与实时待办分工计数（安全手术官 / 架构解耦师 / 全栈护航师 / 契约核验官）、可折叠真实工具调用轨迹、会话 Markdown 审计导出与底部悬浮指令台（`/` 斜杠命令含 `/probe` 护栏压测、输入框 `@` 行内文件联想、`Plan / Review / Auto` 三态模式及实时中断）；右栏提供深石墨**双栏对照（Split）/ 统一视图（Unified）**与**词法级行内差异高亮**，支持**单补丁实时微调并即时触发护栏防火墙复检**、**零改码「护栏压测」现场证明冻结文件与 `eval` 回注拦截**、单卡批准与复制、标准 `.patch` 导出与一键沙盒应用并走完完整 AST 复扫。设置页内置 12 组主流模型预设（含 DeepSeek、豆包、通义千问、硅基流动、智谱 GLM、Kimi、Google Gemini、OpenAI、Anthropic Claude、OpenRouter、Ollama 与自定义接口）。
- **双视图光学架构透视（四层拓扑 + DSM 依赖矩阵 + Mermaid 导出 + 耦合象限）**：内置深石墨「依赖结构矩阵（DSM）」，量化「分层纯净度」与「耦合密度」，支持「全部边 / 逆向与循环 / 仅循环」一键聚焦违规边，点击单元直达导入行、进入「推演断开」或一键**复制确定性 Mermaid 架构图**直接贴入论文 / README；健康护照同步支持 **OASIS SARIF 2.1.0 标准安全导出**（兼容 GitHub Code Scanning 与 VS Code SARIF Viewer）。
- **多目标 AI 上下文手术包（TRAE / Claude Code / Codex · Kimi）**：针对任意模块（含零缺陷文件），基于真实 AST 与冲击波一键切换 TRAE SOLO、Claude Code XML 标签与 Codex 最小补丁三种输出格式，并以四段光学刻度条量化目标源码、上游契约、下游骨架与冻结护栏的确定性 Token 分布与压缩率。
- **Tarjan 循环依赖与最小影响拆环建议**：自动检出强连通分量（SCC），通过反事实图推演（`simulateChange`）计算哪一条 import 边断开后能消除最多依赖环且破坏逆向跨层最少，点击「推演拆环」即可在沙盘中预演断裂导入与影响路径。
- **代码片段快检与离线单文件 HTML 交付**：首页支持直接粘贴任意语言代码片段秒级走完完整 AST 与 48 条规则链路；支持 `npm run build:standalone` 构建零依赖单文件 `release/VibeLens.html`，评委双击即可在断网环境直接体验全部核心闭环。
- **48 条确定性规则 + 供应链幻觉包雷达**：覆盖密钥泄露、RLS/客户端权限、XSS/DOM 注入、SQL 注入（CWE-89）、路径穿越（CWE-22）、SSRF（CWE-918）、Python `pickle`/`yaml.load`/`torch.load` 反序列化、Go Shell 注入与 TLS 绕过、静态部署白屏、空壳占位、WCAG 2.2 AA 真实色值对比度；联动 OSV.dev / deps.dev / npm 检查 npm / PyPI / Go 生态漏洞与 AI 幻觉包。
- **TRAE SOLO 手术契约 + 执行指令 + 沙盒试修闭环**：
  - 编译前执行 7 项契约质量门禁（靶点/冻结一致性、范围互斥、验收完备性）。
  - 一键下载契约 ZIP、桌面版直接写入 `.trae/`（覆盖同名文件或追加合并 Markdown），或一键复制「TRAE 执行指令」（支持配合 `.trae/` 规范与自包含直接粘贴两种模式）。
  - **沙盒试修并实时复检**：对确定性单行缺陷，可仅在浏览器内存按手术靶点白名单应用补丁，并走完整 AST + 规则 + 冻结哈希复检闭环，即时在源码显微镜中查看红绿对照、在时间机器审查两次快照变化，或打包下载修补后源码 ZIP。
- **Web + Windows 桌面伴生双形态**：桌面版（Electron 安全沙盒）支持原生绑定本地目录、递归监听文件变动并增量重解析，在 TRAE 里一边改代码、码镜一边实时复检。

### 3. 技术架构与自证指标

- **技术栈**：React 19 + TypeScript（`strict: true`）+ Zustand + Web Worker + `@babel/parser` + `fflate` + Electron；可选同源 `/api/deep-audit` 语义深诊代理（Key 仅驻留服务端，只传结构摘要不传源码）。
- **内置 4 个真实样本**：
  1. `saas-ops-console`（React + TS + Supabase 密钥裸奔与同源副本传播）
  2. `ghpages-hollow-launch`（部署崩坏、AI 幻觉包、空壳代码与视觉 AI 味）
  3. `xss-coupling-lab`（XSS 注入与三方循环耦合）
  4. `ai-research-backend`（Python FastAPI/PyTorch 反序列化、SQLi/路径穿越/SSRF 与 Go Gin 网关）
- **实测工程门禁**：
  - 单元测试：**35 个测试文件 / 201 条测试全通过**，SARIF 报告经官方 2.1.0 JSON Schema 校验通过
  - 自身代码自检（`npm run audit:self`）：**48 条规则扫描 `src/`，0 阻断、0 警示、就绪分 100 / 100**
  - 响应式与无障碍实测（Playwright Chromium）：1440 / 375 × Gallery / Darkroom 双主题 **28 状态（共 112 态）0 页面报错、0 对比度违例、0 横向溢出**；单文件离线 HTML 经 `scripts/check-standalone.py` 断网实测全样本 0 报错、0 外部请求
  - 自动化交付与 CI：仓库内置 [vercel.json](../vercel.json)（生产安全响应头 + `/api/deep-audit` 路由）、[.github/workflows/ci.yml](../.github/workflows/ci.yml)（五项质量门禁 CI）、单文件离线版 `release/VibeLens.html`、Windows 0.2.1 桌面双安装包与 10 页路演文稿 [vibelens-defense-deck.pptx](vibelens-defense-deck.pptx)

### 4. 提交清单自查（发帖前补充）

- [x] 线上体验链接（GitHub Pages）：https://abzzyyxcpht.github.io/vibelens/
- [x] GitHub 开源仓库链接：https://github.com/abzzyyxcpht/vibelens
- [ ] 上传精选高清截图（位于 `docs/screenshots/flagship-delivery/`：`landing.png`、`repair-agent.png`、`settings-model.png`、`overview.png`、`dsm-matrix.png`、`context-capsule.png`、`overview-quadrant.png`、`ai-research-architecture.png`、`repair-sandbox.png`、`source-sandbox-diff.png`）
- [ ] 上传录制好的 60–90 秒操作演示视频
- [ ] 附上 TRAE 关键开发步骤截图与对应 **Session ID**（确保账号手机号与学生认证一致）

---

## 三、决赛 3 分钟路演 & 现场演示分镜脚本

> **铁律**：现场不靠外网 API、不靠运气，全程使用 Layer 0 端侧引擎与内置真实样本，稳准狠打满每一秒。

| 时间 | 画面 / 操作 | 讲稿要点 |
|---|---|---|
| **0:00–0:25** | 停留落地页（[landing.png](screenshots/flagship-delivery/landing.png)） | 抛出共鸣痛点：“用 TRAE 写代码很快，但很多同学都遇过——AI 生成几十个文件后不敢乱改，修一个 Bug 改崩三个页面，交作业前才发现密钥裸奔、PyTorch 加载漏洞或循环依赖。码镜 VibeLens 就是给 TRAE 装上架构透视仪和手术护栏。” |
| **0:25–0:55** | 点击样本 4「科研实验 · AI 推理与 Go 网关」→ 切到「架构探索」（[ai-research-architecture.png](screenshots/flagship-delivery/ai-research-architecture.png)） | 展示多栈真实解析能力：“这是典型的大学生科研后端——Python FastAPI + PyTorch 推理加上 Go 网关。零 API Key、2 毫秒在浏览器 Worker 内完成全量解析，零未解析导入，自动分层并精准揪出 `torch.load` / `yaml.load` 反序列化、SQL f-string 注入、路径穿越、SSRF、Go Shell 注入和 `go.mod` 供应链依赖。” |
| **0:55–1:30** | 切样本 3「评论区 · 注入与循环耦合」→ 总览页（[overview.png](screenshots/flagship-delivery/overview.png)）→ 点「推演拆环」（[simulation.png](screenshots/simulation.png)） | 展示结构推理深度：“总览页不仅给出五维就绪分和文件点阵，还通过 Tarjan SCC 和反事实图推演，直接算出最该断开的逆向跨层边 `api.js:1 → session.js`。点一下‘推演拆环’，沙盘立即证明断开这一条边环分量 `-1`，且只影响 2 个文件——点文件路径还能直达源码行。” |
| **1:30–2:15** | 「风险中心」点「纳入筛选结果」→「修复工作台」→ 点「编译 TRAE SOLO 契约」→ 展示 7 项质检 +「复制 TRAE 指令」→ 点「沙盒试修并复检」（[repair-sandbox.png](screenshots/flagship-delivery/repair-sandbox.png)） | **全场最高潮（闭环核爆点）**：“把勾选的风险编译成 TRAE SOLO 手术契约：明确 5 个允许修改的手术靶点、6 个绝对冻结的白名单文件，通过 7 项质量检查，一键就能复制 TRAE 执行指令或写入 `.trae/`。现在我们点击‘沙盒试修并复检’——码镜严格只在靶点内应用确定性补丁，并走一遍完整 AST 复扫：阻断瞬间从 5 条降到 1 条，冻结文件改动 0 处，剩下的需要业务判断的 `document.write` 和循环依赖诚实地留给 TRAE 按契约处理。” |
| **2:15–2:40** | 点开已修补文件 →「对照试修前」（[source-sandbox-diff.png](screenshots/flagship-delivery/source-sandbox-diff.png)）→「时间机器」→「健康护照」 | 展示可验证交付：“源码显微镜直接看红绿对照；时间机器自动留存两次快照对比；最后导出上线健康护照与纯净架构蓝图，还有 Windows 桌面实时哨兵版可以伴随 TRAE 边写边检。” |
| **2:40–3:00** | 回到总结页 / 数据定格 | 收尾强记忆点：“我们用码镜自己的 48 条规则反扫码镜全部源码，拿到 0 阻断、0 警示、100/100 就绪分，201 条单元测试全部通过，原生支持 SARIF 2.1.0、Mermaid、多格式上下文包与单文件离线 HTML 双击体验。码镜不是替代 TRAE，而是让每一位用 TRAE 创造的同学，都能看懂架构、守住边界、放心交付。” |

---

## 四、决赛评委高频追问 Q&A（10 组备答）

1. **Q：和直接把代码丢给大模型做 Code Review 相比，码镜的优势在哪？**  
   A：大模型做全仓 Review 有三大硬伤：上下文截断导致依赖漏看、每次回答不确定、没有硬性的只读边界约束。码镜 Layer 0 完全基于端侧确定性 AST、Tarjan SCC 和 48 条静态规则——同一份代码永远给出逐字节一致的文件、行号、CWE、冲击波和冻结白名单，零费用、断网可用、源码不离本机；即使启用可选的语义深诊，也只传 ≤16000 字符的结构摘要，绝不裸传源码。
2. **Q：为什么强调“冻结白名单”和“TRAE 修复契约”？**  
   A：AI 编程最让人头疼的不是“修不好”，而是“修一处改坏三处”。码镜先算清 Blast Radius，把必须改的收束成最小手术靶点，把上游调用方和无关配置锁进冻结白名单，输出 TRAE 原生读取的 `.trae/rules/vibe-guard.md` 与 `.trae/specs/vibe-fix-spec.md`，修复后用 FNV-1a 内容哈希复检冻结文件是否被越界改动，把“口头提醒 AI 别乱改”变成可机器核验的工程契约。
3. **Q：沙盒试修的复检结果是预设好的演示数据吗？**  
   A：绝对不是。项目工程规范硬性禁止写死任何演示数据。点击「沙盒试修并复检」后，引擎会真实修改内存中的源码字符串，重新送入 Web Worker 做 AST 解析、重新建图、重跑 48 条规则、用 FNV-1a 校验冻结文件哈希并写入 IndexedDB 快照。因此像 `document.write` 或 SQL 注入这类需要业务语义重构的缺陷，复检后依然会如实标为「仍存在」，绝不伪造满分。
4. **Q：你们如何处理大型仓库（比如几百个文件）的性能与可读性？**  
   A：三层保障：第一，AST 解析全部放在 Web Worker 异步执行并按批次上报进度，不阻塞 UI 线程；第二，超过 35 个文件自动切入「风险与核心子图」（风险文件 + 高耦合核心 + 入口 + 1 跳邻接，上限 48 节点），随时可切全量；第三，我们实测 180 文件 / 616 边的仓库从接入到就绪仅需 ~165ms，平移与滚轮缩放帧间隔均 < 9ms。
5. **Q：如何防止静态规则误报过多，把学生吓跑？**  
   A：第一，区分高置信阻断（`blocker`）与警示（`warning`），并提供「全栈默认 / 交卷 10 秒核验 / 仅安全」三档预设；第二，像路径穿越和 SSRF 规则做了同函数前向防护检测（识别到 `basename` / `realpath` / `ALLOWED_HOSTS` 自动放行），`SEC-008` 只匹配拼接/插值而不误报参数化查询；第三，最硬的证明是 `npm run audit:self`——用全部 48 条规则扫码镜自己 160+ 个文件，0 误报、就绪分 100。
6. **Q：AI 幻觉包（Slopsquatting）是怎么检测的？断网怎么办？**  
   A：解析 `package.json`、`requirements.txt`、`pyproject.toml`、`go.mod` 后，并发调用免费公开的 OSV.dev、deps.dev 与 npm Registry（6 并发、8s 超时、IndexedDB 24 小时缓存），结合包是否存在、注册天数（<30 天突击抢注）与热门包 Levenshtein 编辑距离（≤2 拼写仿冒）综合研判；断网时静默降级为本地缓存 + 离线兜底并在状态栏标明，不阻断主流程。
7. **Q：你们怎么保证分析的隐私安全，尤其是学生上传自己的科研代码？**  
   A：所有核心分析（解析、建图、审计、冲击波、推演、契约、沙盒试修）都在浏览器或本地 Electron 进程完成，源码零上传；GitHub 接入只读公开仓库；供应链只发包名和版本号；桌面端开启 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`，写权限严格锁死在项目 `.trae/` 子目录且通过原子替换与哈希比对防误覆盖。
8. **Q：非计算机专业的大学生能用得明白吗？**  
   A：我们刻意做了「信息减法」与导览设计：首屏点「跟随样本导览」有 5 步 60 秒交互式闭环导览；总览页直接告诉你“首要关注哪一条、为什么优先、下一步点哪里”；专业术语如阻断、循环依赖、手术靶点都附带通俗解释；不会改代码也没关系，点击「复制 TRAE 指令」直接粘贴回 TRAE 即可。
9. **Q：除了 JS/TS，科研同学大量用 Python 和 Go，支持到什么程度？**  
   A：内置 Python 与 Go 静态解析器，覆盖导入依赖、标准库识别、FastAPI/Flask/Gin/net/http 路由与外部端点、`requirements.txt`/`pyproject.toml`/`go.mod` 依赖清单，并针对科研与后端高频雷区专项编写了 `torch.load` / `pickle` / `yaml.load` 反序列化、SQL 注入、路径穿越、SSRF、Go Shell 注入与 TLS 校验关闭等规则，样本 4 可以现场验证。
10. **Q：赛后还有哪些长期演进规划？**  
    A：一是深化与 TRAE 插件/MCP 的双向联动（在 TRAE 内直接调用码镜契约与复检接口）；二是补齐 Java / Rust 解析器与团队级 `vibelens.rulepack/1` 规则市场；三是支持 macOS / Linux 桌面端签名打包与 CI/CD GitHub Action 一键接入，让码镜从个人 Vibe Coding 工具成长为轻量级全流程工程护栏。
