# VibeLens 0.2 工程工作空间

2026 年 12 月 11 日。本轮从现有工作树继续开发。先核对 main 的未提交差异、Vite 端口和可运行脚本，再用 Chromium 记录改造前的页面。旧版图片、品牌资产和分析测试均保留。

## 从一条发现走到复检

打开首页的「评论区」样本。在总览点击首要风险的「查看证据」，可看到规则、文件、行号与排序依据。点击「定位源码」到达对应行，右侧可以切换风险、引用方和导入项。返回架构后，选中模块，从「追踪依赖」选择方向、深度和目标，路径上的导入行可以再次打开原文。

在风险队列勾选同一发现，进入「修复工作台」编译。展开质量检查，核对修改靶点、冻结文件以及仍在契约范围外的阻断。下载的 ZIP 包含 Fix Spec 和 Guard。实际修改文件后重新导入同一个项目，复检会对照编译时的基线。进入时间机器可核对真实快照，最后在发射台查看发布检查及待核验项。

内置样本每次重载都会读取同一份随包源码。想观察一次真实的修复前后变化，应使用可在本机修改的工程。验收使用了本地 JS 工程，修复后重新导入，得到下图中的比较结果。

![本地项目修复后形成的真实快照对比](screenshots/flagship-delivery/change-review.png)

## 设计研究和取舍

| 查阅的操作 | 在 VibeLens 的落点 |
|---|---|
| Codex 将本地改动、文件和审查反馈放在可互相定位的上下文中。[Code review](https://learn.chatgpt.com/docs/code-review?surface=app) | 路径上的每一跳指向真实导入行，文件搜索结果打开源码。 |
| Cursor 的审查改进支持从变更摘要直接聚焦到文件。[Layout and review improvements](https://cursor.com/changelog/2-3) | 风险定位传递文件与行号，版本对照保留双方行号。 |
| ZCode 在文件树中保留工作区上下文，并提供文件预览。[任务与文件管理](https://zcode.z.ai/cn/docs/task-management) | 树、阅读区和引用证据并排。窄屏只展开当前要操作的面板。 |
| Linear 把进入队列的事项组织为可处理的工作流。[Triage](https://linear.app/docs/triage) | 风险可以按文件成组勾选。选中项、证据与契约范围相互关联。 |
| Raycast 将搜索、键盘选择和对当前结果执行操作接在一起。[Navigation](https://manual.raycast.com/navigation) | 全局命令按对象分类。搜索、方向键和 Enter 可以直达当前文件、具体规则或图节点。 |
| Claude Code 区分文本编辑、快速命令、模式切换和回溯。[Interactive mode](https://code.claude.com/docs/en/interactive-mode) | 输入与中文输入法组合期间保留文本编辑语义，Esc 分层退出。 |
| Kimi Code 将工作区、会话和文件预览分区，并提供上下文相关快捷键。[Interface tour](https://www.kimi.com/en/help/kimi-code/desktop-interface-and-sessions) · [Keyboard shortcuts](https://moonshotai.github.io/kimi-cli/en/reference/keyboard.html) | 项目入口记录最近位置，恢复时重新读取项目并验证文件和发现仍存在。 |

## 设计系统

保留「折光界面」标记。首页把镜筒环、斜切面和焦点展开成一组光学剖面。深石墨承载总览的健康读数与架构拓扑。健康光圈的五组数据来自当前快照。风险等级通过文字、标记和颜色共同表达。

- **色彩。** 核对两套候选值后，以运行界面的暖纸、墨色与层级分隔为基准。保留浅色 `--paper #F4F3EE`、`--ink #15171A`、`--line #E5E2D9` 等七个实际采用的值，修正旧色表和启动外壳的主题色。在测试中逐项对照文档中的二十个双主题颜色角色。品牌钴蓝用于选中、链接及数据强调，铜色标记修复边界，风险与提示使用各自语义色。[规范](../.trae/rules/visual-guard.md) · [代码令牌](../src/styles/tokens.css)
- **字体。** 拉丁正文和代码使用随包 Geist 与 Geist Mono，保留 SIL OFL 许可。两个可变 WOFF2 文件合计约 141 kB。中文按 Windows、macOS 和 Linux 已安装字形回退。UI 正文 14px、行高 1.6。代码字号 12、13、14px 可选，重启即应用。文件名、行号和计数使用等宽数字。[Geist 字体与许可证](https://vercel.com/font)
- **空间。** 采用 4px 间距基准、4–12px 圆角、分层表面和轻分隔。宽屏导航显示完整目的地，小屏导航可横向滚动。源码、修复文档和变更台账各自拥有阅读滚动区。
- **反馈。** 点击、键盘聚焦、按下和禁用有独立状态。扫描进度来自 Worker，复制失败会告知结果并归还焦点。短通知悬停可停留。选中、路径和进入动效遵循系统减少动态效果与应用内偏好。

## 页面和交互

| 页面 | 主要变化 |
|---|---|
| 首页 | 导入文件夹、打开 ZIP 和真实样本直接可达。收起原有重复卖点、装饰编号和模拟检查清单。最近项目最多保留六个，本地项目由用户重新授权读取。 |
| 项目总览 | 五维就绪读数和首要风险占据首屏，下一层给出队列、层分布和历史变化。展开建议可查评分因素。 |
| 架构探索 | 支持完整图、风险聚焦、循环定位和方向/深度追踪。跨层边走节点间隙。拖动平移、Ctrl/⌘ 加滚轮缩放、方向键导航节点、Enter 选择。 |
| 风险中心 | 双栏分别处理队列与证据。支持多条件过滤、按文件分组、批量纳入修复、影响范围及建议优先级解释。AI 建议单独标注待核实。 |
| 源码显微镜 | 目录树、代码和上下文联动。支持文本搜索、`:行号`、行锚点、引用跳转、复制上下文、本地版本逐行 Diff。一次最多挂载 120 行，可跨整份文件查找。 |
| 修复工作台 | 契约原文与目标、冻结范围并排。导出前检查目标、白名单、冻结、交叉冲突、验证条件、产物完整和范围外阻断。有范围外阻断仍可处理当前契约，发布判断保留该风险。 |
| 时间机器 | 自动选择可比较的最新快照，允许手选。展开查看新增与移除的风险、同一 ID 的等级变化、文件和依赖边变化。旧记录缺少明细时只提供已有指标。 |
| 发射台 | 汇合就绪分、发布判断与检查项。可只看有风险或待核验的项目，从这里返回修复或快照审查。 |
| 命令、设置与桌面 | Ctrl/⌘+K 覆盖文件、模块、风险、规则、项目及操作。规则搜索直达命中项。设置在宽屏分栏，页签支持方向键，Tab 保持在弹窗内。桌面窗口沿用同一套品牌和分析流程。 |

![首页](screenshots/flagship-delivery/landing.png)

![总览](screenshots/flagship-delivery/overview.png)

![架构追踪](screenshots/flagship-delivery/dependency-route.png)

![风险队列与证据](screenshots/flagship-delivery/risk-inbox.png)

![真实仓库文件的版本对照](screenshots/flagship-delivery/source-version-diff.png)

![契约检查](screenshots/flagship-delivery/quality.png)

## 工程与隐私

基础分析、代码对照、图追踪和契约编译均在本机执行。在线供应链核验使用包名、版本和生态信息，失败时保留离线状态。在此次检查中发现，旧版可选语义请求会携带脱敏代码窗口。0.2 改为发送项目名、文件路径、层级与行数、调用类型、规则和位置。传输结构中源码片段为空，代理也会拒绝含旧片段的请求。AI 研判不进入基础健康快照。模拟推演不写回分析结果。

工作位置保存在本地。浏览器没有持久文件句柄时，需要重新选择文件夹或 ZIP。源码 Diff 的对照文本只在当前阅读会话内存在。契约编译时间保存在会话记录，固定证据与选择在不同时间生成的 Markdown 和 ZIP 可逐字节比较。

## 性能实测

| 项目 | 本轮基线 | 升级后 | 复核后（当前） |
|---|---:|---:|---:|
| 首入口 JS，gzip | 194.83 kB | 189.33 kB | 191.79 kB |
| 首入口 CSS，gzip | 19.94 kB | 25.28 kB | 25.69 kB |
| AST Worker，构建产物 | 335.50 kB | 335.50 kB | 335.50 kB |
| 184 文件项目的优先级冷算中位数，11 轮 | 16.6 ms | 16.8 ms | — |

命令、源码、设置和其他浮层按需加载。其中源码另有约 4.71 kB gzip 的 JS 和 1.88 kB gzip 的 CSS。总览与风险页对同一份扫描共用排序结果。该目录实测 198 个节点、484 条边，36 次平移事件到下一动画帧的中位数为 0.4 ms、P95 为 1.2 ms，此数值只描述事件到回调的间隔。用仓库中的 `store.ts` 测试跨页跳行，六次均与磁盘原文一致，含浏览器自动化开销的中位数为 54.5 ms。

复核轮在一个独立生成的项目上重新实测（180 文件 / 180 节点 / 616 条依赖边 / 8 组循环，全部走真实 Worker 管线）：接入到就绪 165 ms；优先级冷算中位数 4.8 ms；平移 36 次与 Ctrl+滚轮缩放 12 次期间最长帧间隔 5.0 ms / 8.3 ms，没有超过 50 ms 的帧，也没有长任务；视图切换总览 13 ms、风险中心 38 ms、架构首次挂载 111 ms。


## 实机验收

| 项目 | 结果 |
|---|---|
| TypeScript、Vitest、静态构建 | `npx tsc --noEmit`、`npm test`、`npm run build` 均成功。21 个测试文件，136 条通过（复核轮新增 15 条快捷键测试）。 |
| 样本审计 | `npm run audit:samples` 通过。运营台、静态发布、评论区的基础规则发现分别为 7、25、9 条。浏览器在线供应链核验可增加外部数据库发现。 |
| 项目自检 | `npm run audit:self` 通过。148 个文件，41 条规则，零发现，零未解析依赖，零循环，就绪度 100/100。沿用原有样本与规则定义排除项。 |
| 窗口与主题 | 1920×1080、1440×900、1280×720、375×812 各测浅深两套主题，每组 18 个真实渲染状态。覆盖首页、工作区、源码、设置、三个抽屉页签、命令、护照、评分依据、推演和快捷键。复核轮扩为 22 个状态、共 176 张截图。 |
| 运行时文字 | 144 个状态合计 9,780 个可见文字样本，最低 4.92:1。低于 11px 的采样仅有 10px 拉丁字标和 10.5px 架构层计数。16 个节点的第二行最低 6.28:1，弱化节点最低 7.92:1。复核轮独立扫描 256 条采样：非禁用且 ≥11px 的文字对比度不足 0 组；弱化节点名与元信息 8.16:1，目标节点 6.9:1。 |
| 滚动和焦点 | 所测状态页面横向溢出为零，未收到浏览器 pageerror。验证了分隔条拖动、Home 复位、方向键微调、Tab 循环和 Esc 归还焦点。搜索无结果时按 Enter 保持原状态。 |
| 断网工作 | 在子路径首次安装静态缓存后断开浏览器网络。重新加载、解析内置样本、检索规则、下载 Fix Spec 与 Guard、重新打开最近项目和恢复架构页均成功。缓存中有 61 项，包括 AST Worker。也验证了首次导入项目前从全局命令搜索 XSS-001。 |
| 真实工程 | 从本机导入仓库文件验证风险筛选与代码定位。另用本地文件夹完成编译、修改、复扫及快照对比。复检保留原契约的非默认规则集。 |
| 确定性与外部证据 | 测试比较不同时刻的契约 Markdown 与 ZIP 字节。对证据降级、过期契约、冻结区外改动、旧快照等情况分别验证。缺少证据时不会把风险计为已消除。 |

文字检查读取实际渲染字号、墨色和透明度。背景采自在同一布局中临时隐藏文字后的截图，对滚动裁切区域按可见交集取样。自动化门槛采用 WCAG 正常文本 4.5:1、大字 3:1。另以鼠标、键盘、触屏仿真和逐张原图复核交互与视觉。[运行时采样记录](screenshots/flagship-delivery/runtime.json) · [WCAG Contrast Minimum](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)

复现工程检查后，在安装了 Python Playwright、Chromium、Pillow 的环境中运行 `python scripts/check-workspace-ui.py --production`。断网闭环可用 `python scripts/check-offline-workspace.py` 独立复跑。两个脚本会自行启动临时静态服务并在结束时关闭。

## 交付与边界

- [总览原图](screenshots/flagship-delivery/overview.png) · [架构原图](screenshots/flagship-delivery/architecture.png) · [窄屏架构](screenshots/flagship-delivery/architecture-mobile.png) · [深色总览](screenshots/flagship-delivery/overview-dark.png)
- [风险中心](screenshots/flagship-delivery/risk-inbox.png) · [深色源码](screenshots/flagship-delivery/source-reader-dark.png) · [已编译的修复工作台](screenshots/flagship-delivery/repair-final.png) · [发射台](screenshots/flagship-delivery/launch.png)
- [命令搜索](screenshots/flagship-delivery/commands.png) · [设置](screenshots/flagship-delivery/settings.png) · [Windows 窗口](screenshots/flagship-delivery/desktop-window.png) · [改造前总览](screenshots/flagship-delivery/before-overview.png)
- Git 变更集中在应用外壳、各工作区、展示层的依赖追踪与排序缓存、健康快照、复检与契约导出、浏览器离线缓存、Windows 版本入口、新增测试与实机证据。本轮在原有未提交内容上增量实现，交付时仍在本地 main 工作树中。
- 旧快照能显示其已记录的摘要。缺少逐条等级或边明细时，界面注明明细不可用。本地项目重新打开需要选择原目录或 ZIP。浏览器验收覆盖 Chromium。实体触控板、Safari 与 Firefox 尚无本轮实机记录。
- Windows 便携版使用隔离配置实测。安装包通过压缩包完整性与内嵌应用核验，未在用户系统执行安装向导。两个 Windows 包均无代码签名。本轮无需生产模型 Key，未验证商业模型服务的实时响应。


### Windows 文件核验

| 文件 | 字节数 | SHA-256 |
|---|---:|---|
| [0.2.0 便携版](../release/VibeLens-0.2.0-portable.exe) | 111,137,621 | `7cd8394c7f19dae8d9f649298274b9c9321eb05d2ccbc962f1b3beb60262dd98` |
| [0.2.0 安装版](../release/VibeLens-0.2.0-setup.exe) | 122,152,382 | `de7a2245b9d7511ffc23e0af73aa8c305966ed88b5c0992f71156993e657779e` |

安装版通过内嵌压缩包 CRC 校验，69 个生产文件与最终构建逐一匹配。便携版启动后验证了冷启动规则检索、样本扫描、主题、窗口标题、最大化、还原和关闭。旧 0.1.0 两个文件在打包前后的 SHA-256 相同。

上面是 2026-12-11 晚独立复核并修复（和弦快捷键、右键菜单、总览预览等）之后重新构建的产物；从便携版解包出的 `app.asar` 中已核对到本轮新增的字符串。0.1.0 的旧包已删除。

打包与浏览器检查产生的解包副本、临时目录和中间截图均已清理；`.screenshots/` 在忽略列表中，不再保留可再生的大文件。
