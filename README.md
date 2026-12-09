<p align="center">
  <img src="public/logo.svg" width="76" height="76" alt="码镜 VibeLens 光学镜片标记" />
</p>

# 码镜 VibeLens

端侧代码架构透视、缺陷锚定与 TRAE 修复契约编译工作台。面向 Vibe Coder：接入源码后，用真实 AST 图谱回答三个问题——问题在哪、改动会波及谁、如何让 TRAE 安全地改。

Layer 0（架构透视、规则审计、冲击波、契约编译、健康护照、蓝图导出）零 Key、零付费、断网可用；语义深诊为可选增强，Key 只存在于服务端。

![码镜 VibeLens 光学落地页](docs/screenshots/landing.png)

<p align="center">
  <img src="docs/screenshots/overview.png" width="49%" alt="项目驾驶舱总览" />
  <img src="docs/screenshots/architecture.png" width="49%" alt="架构画布与可调分栏" />
  <img src="docs/screenshots/source-lens.png" width="49%" alt="源码显微镜" />
  <img src="docs/screenshots/settings.png" width="49%" alt="设置与外观" />
  <img src="docs/screenshots/darkroom.png" width="49%" alt="Darkroom 深色主题" />
  <img src="docs/screenshots/command-palette.png" width="49%" alt="命令面板" />
</p>

## 本地运行

```bash
npm install
npm run dev          # http://localhost:5173
npm test             # 单元测试
npm run audit:samples # 三个内置样本的真实数值基线
npm run audit:self   # 用码镜自身规则扫描 src/（0 阻断、就绪分 ≥95 才通过）
npm run build        # 产物在 dist/，base: './'，可静态托管到子路径
npm run preview
```

不想敲命令：Windows 双击根目录 `启动码镜.cmd`；macOS / Linux 运行 `./start-vibelens.sh`。脚本会自动安装依赖、构建并打开 `http://localhost:4173`。

## Windows 桌面版

- 免安装版：`release/VibeLens-0.1.0-portable.exe`（约 106 MB，双击即用）；根目录 `启动码镜桌面版.cmd` 可一键拉起。
- 安装版：`release/VibeLens-0.1.0-setup.exe`（约 117 MB，按用户安装、可选目录）。
- 源码运行：`npm run desktop`；重新打包：`npm run desktop:pack` / `npm run desktop:installer`。
- 桌面能力：原生目录选择即绑定；递归文件监听（360ms 去抖）后增量重解析，只重算变更文件；暂停 / 恢复监听；修复契约可预览、覆盖或合并写入项目 `.trae/` 目录。
- 标题栏与窗口：一体化 60px 标题栏，品牌 / 项目面包屑 / 命令与操作 / 窗口键分区；46×32px 原生风格最小化、最大化、关闭按钮，最大化时切换还原图标，双击空白标题栏最大化或还原，拖拽区与 `no-drag` 控件分离。
- 设置：顶栏「更多 → 设置」或命令面板打开；可切换 Gallery / Darkroom、完整 / 精简动效、舒适 / 紧凑密度，并查看本地项目监听状态与版本。
- 安全模型：`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`；渲染层只通过 preload 白名单 IPC 访问文件系统；`vibelens://` 自定义安全协议加载静态资源（保留 Web Worker）；路径穿越拒绝；写操作仅允许 `.trae/` 且限制单文件与总量；不开启远程模块。
- 说明：EXE 未做代码签名，首次运行 Windows SmartScreen 需点击「更多信息 → 仍要运行」。桌面端当前只验证 Windows x64。

首屏点「开始演示」，会用内置真实样本走完 60 秒闭环：AST 解析 → 缺陷锚定 → 冲击波 → 契约编译 → 健康护照。全部结果由端侧引擎实时计算。

自检忽略机制在 `scripts/self-audit.config.json`：只允许「内置样本目录」与「规则定义自身的模式字面量」两类条目，每条必须写理由，且禁止忽略 `core / components / state / lib` 整体。

## 功能边界

- 接入：文件夹、ZIP、公开 GitHub 仓库、三个内置真实样本；上限 400 文件 / 单文件 320 KB / 总量 12 MB / ZIP 24 MB。支持 `?repo=owner/name`、`#repo=owner/name` 预填 GitHub 接入表单（点击「读取」后才发起请求），项目胶囊菜单可复制分享链接。
- 分析：Worker 侧 AST；四层架构 `ui / logic / data / external`；Tarjan SCC；反向 8 层 / 正向 3 层冲击波；手术靶点与冻结白名单。
- 多栈：JS / TS / JSX / TSX、Vue SFC（script / template / style 拆分，`v-html` 与样式规则命中）、Python（import / from import、FastAPI / Flask 路由、硬编码密钥、eval / exec / subprocess）、tsconfig / jsconfig `compilerOptions.paths` 别名。
- 大仓库：文件数 > 35 默认「风险子图」，工具栏可切「全量蓝图」；子图 = 风险文件 + 高耦合核心 + 入口 + 1 跳邻接，最多 48 个文件，确定性裁剪。
- 规则：五类注册表；预设「全栈默认 / 交卷 10 秒核验 / 仅安全」；支持导入 `vibelens.rulepack/1` 自定义规则包（单包 ≤50 条，声明式正则）；WCAG 2.2 AA 对比度按真实颜色与相对亮度计算。
- 闭环：缺陷抽屉显示「修复预演」（勾选后预计就绪分与清零阻断数）；契约页为高频确定性缺陷生成最小修改 Diff；外部 HTTP 端点提供「现场探测可达性」（仅点击触发，展示状态码 / 耗时 / CORS 结论）。
- 驾驶舱：左侧固定导航分为总览 / 架构 / 风险 / 修复 / 时间 / 发射六站；总览汇总就绪分、五维评分、风险计数、优先缺陷、图层分布、变更与启动检查；风险中心与修复工作室为全宽工作区；源码显微镜按行号展示真实源码、风险行与修复建议。
- 时间机器：每次扫描写入健康快照（IndexedDB，去重、上限 60 条），可选任意两次快照对比就绪分、阻断、风险包与图层变化。
- 发射台：七项上线检查（安全 / 供应链 / 部署 / 架构 / 视觉 / 移动端 / 功能）按真实规则结果显示通过、风险或未检查，不伪造通过状态。
- 桌面实时哨兵：绑定本地项目后监听文件变化，顶栏显示「监听中 / 已暂停」；变更只重解析受影响文件并保留当前选择。
- 供应链：OSV.dev / deps.dev / npm Registry 免费接口，6 并发、8s 超时、IndexedDB 24h 缓存，失败静默降级并给出离线兜底。
- 复检：每次扫描写入本地健康快照，修复后重新接入同一项目自动显示就绪分变化、阻断清零与风险包移除。
- 交付：TRAE 三件套修复契约 ZIP、上线健康护照（PNG 2x / Markdown）、纯净架构蓝图（SVG / PNG 2x）。
- 机器可读契约：`public/llms.txt` 描述能力边界、规则包格式与契约输出规范。
- GitHub 接入只读公开仓库；未认证 API 限额 60 次/小时，限额耗尽会明确提示「改用 ZIP / 本地文件夹」，批量拉取失败过多时中止，不生成失真的依赖图。

详细契约、评分口径与验证基线见 [docs/SPEC.md](docs/SPEC.md)。

## 语义深诊部署（可选）

前端只调用同源 `/api/deep-audit`，不会读取或回显 Key。服务端把 Key 通过环境变量注入，并按 AST 预切片（≤16000 字符）转发到 OpenAI 兼容接口。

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

- 视觉方向「光学编辑部 / Optical Editorial」：暖纸 `#F1F0EA`、墨黑 `#121418`、钴蓝 `#2149D8`、铜色校准标记；用编辑式大标题、开放分栏与精密刻度替代通用白卡片仪表盘。
- 品牌标记「半镜 · 半光圈」：右侧实心镜面承载结构，左侧光圈叶片承载洞察，钴蓝焦点是全系统唯一高饱和强调色。矢量源文件在 [public/brand](public/brand)，完整规范见 [品牌板](docs/brand/brand-board.png)；三个方向的探索见 [方向板](docs/brand/logo-directions.png) 与 [融合稿](docs/brand/logo-refinements.png)。
- 落地页是完整产品页：版本条、光学图纸、实时检查样张、三个问题、60 秒闭环与真实样本；所有数字与预览均来自内置真实样本。
- 驾驶舱：就绪分横带 + 五维刻度 + 风险矩阵；焦点队列用编辑式列表，架构、变更、发射合并为右侧仪器读数，减少卡片套卡片。
- 工作台：白色画布 + 白色抽屉，1px 仪器边框、轻阴影；画布保留四层拓扑、冲击波与源码显微镜。
- 排版：正文 14px / 行高 1.62，页面标题 38px，区块标题 28px，元信息不低于 10px，路径 / 行号 / 版本 / 风险编号统一等宽与 tabular-nums；系统字体优先（Segoe UI Variable / SF / MiSans / Microsoft YaHei），不依赖外链字体。
- 双主题：Gallery 暖纸浅色与 Darkroom 低照度深色，顶栏或设置切换并记忆；设置页支持完整 / 精简动效与舒适 / 紧凑密度，并可一键重置外观与视图。
- 图标与控件：导航、窗口按钮、主题、复制、关闭均使用同一线宽的 SVG；窗口按钮采用 46×32px、无外框、关闭键红色悬停的原生 Windows 布局，最大化状态会切换为还原图标。
- 交互：`Ctrl/Cmd + K` 命令面板支持按文件路径、缺陷、模块、规则 ID、CWE 与命令名称搜索；结果分组、方向键选择、Enter 执行、Esc 关闭。可拖拽架构分栏（340–640px，方向键可调，双击复位）、源码行号高亮与一键复制修复上下文；支持 `R` 重置画布、`1 / 2 / 3` 切换样本、`Esc` 关闭浮层。
- 便利性：记住上次工作区；缺陷路径与行号可一键复制；健康分下方直接展示五维权重与阻断封顶规则；风险等级、循环、风险包、架构层均有通俗解释；设置页可重置偏好。
- 响应式：1920 / 1440 / 1280 / 375 四档实测无横向溢出；≤820px 切换单列、横向导航与底部面板切换器，架构节点自动压缩到 64px 列宽。

## 已知边界

- 命令面板的搜索范围是已加载项目的文件路径、缺陷、模块、规则与命令元数据，不做源码全文索引；源码内容检索仍通过风险列表与源码显微镜完成。
- 发射台的「移动端」与「供应链」检查在没有真实证据时显示「未检查」，不会伪造成通过；桌面端 x64 已实测，macOS / Linux 未打包验证。
- 语义深诊需要服务端配置 Key；未配置时明确降级为确定性引擎，不发起请求。
- 供应链核验需要网络；断网时显示离线兜底，就绪分不依赖外部接口。
- 桌面 EXE 未签名；安装包与便携版首次运行可能触发 SmartScreen 提示。

## 隐私

用户源码只在浏览器内解析，不上传到任何端点；GitHub 接入仅读取公开仓库；供应链只发送包名与版本；语义深诊只发送 AST 预切片与脱敏后的字面量占位。
