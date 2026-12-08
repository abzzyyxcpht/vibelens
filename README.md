# 码镜 VibeLens

端侧代码架构透视、缺陷锚定与 TRAE 修复契约编译工作台。面向 Vibe Coder：接入源码后，用真实 AST 图谱回答三个问题——问题在哪、改动会波及谁、如何让 TRAE 安全地改。

Layer 0（架构透视、规则审计、冲击波、契约编译、健康护照、蓝图导出）零 Key、零付费、断网可用；语义深诊为可选增强，Key 只存在于服务端。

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

首屏点「开始演示」，会用内置真实样本走完 60 秒闭环：AST 解析 → 缺陷锚定 → 冲击波 → 契约编译 → 健康护照。全部结果由端侧引擎实时计算。

自检忽略机制在 `scripts/self-audit.config.json`：只允许「内置样本目录」与「规则定义自身的模式字面量」两类条目，每条必须写理由，且禁止忽略 `core / components / state / lib` 整体。

## 功能边界

- 接入：文件夹、ZIP、公开 GitHub 仓库、三个内置真实样本；上限 400 文件 / 单文件 320 KB / 总量 12 MB / ZIP 24 MB。支持 `?repo=owner/name`、`#repo=owner/name` 预填 GitHub 接入表单（点击「读取」后才发起请求），项目胶囊菜单可复制分享链接。
- 分析：Worker 侧 AST；四层架构 `ui / logic / data / external`；Tarjan SCC；反向 8 层 / 正向 3 层冲击波；手术靶点与冻结白名单。
- 多栈：JS / TS / JSX / TSX、Vue SFC（script / template / style 拆分，`v-html` 与样式规则命中）、Python（import / from import、FastAPI / Flask 路由、硬编码密钥、eval / exec / subprocess）、tsconfig / jsconfig `compilerOptions.paths` 别名。
- 大仓库：文件数 > 35 默认「风险子图」，工具栏可切「全量蓝图」；子图 = 风险文件 + 高耦合核心 + 入口 + 1 跳邻接，最多 48 个文件，确定性裁剪。
- 规则：五类注册表；预设「全栈默认 / 交卷 10 秒核验 / 仅安全」；支持导入 `vibelens.rulepack/1` 自定义规则包（单包 ≤50 条，声明式正则）；WCAG 2.2 AA 对比度按真实颜色与相对亮度计算。
- 闭环：缺陷抽屉显示「修复预演」（勾选后预计就绪分与清零阻断数）；契约页为高频确定性缺陷生成最小修改 Diff；外部 HTTP 端点提供「现场探测可达性」（仅点击触发，展示状态码 / 耗时 / CORS 结论）。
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

- 现代简约主题：浅灰底、白色卡面、黑色主按钮、蓝色强调；8–14px 圆角、轻阴影；无紫蓝渐变、无毛玻璃、无 Emoji、无外链字体。
- 空态是完整落地页：Hero、产品预览、三个问题、60 秒闭环与真实样本；载入后进入白色画布 + 白色抽屉工作台。
- 画布左下浮动缩放簇与图层 chips；点击缺陷或架构节点进入「X 光聚焦」：未波及节点降至 35%，靶点蓝色、手术靶点琥珀、冻结白名单灰色虚线。
- 快捷键：`R` 重置画布、`1 / 2 / 3` 切换内置样本、`Esc` 关闭浮层。
- 响应式：桌面 `1440×900` / `1280×720` 无页面级双滚动；`≤820px` 切换单列与底部「架构画布 / 缺陷与契约」标签，`375px` 起零横向溢出。

## 隐私

用户源码只在浏览器内解析，不上传到任何端点；GitHub 接入仅读取公开仓库；供应链只发送包名与版本；语义深诊只发送 AST 预切片与脱敏后的字面量占位。
