# 发布候选清单（v1.0.0-rc.1）

> 状态说明：代码质量门全部通过，可作为发布候选；提交材料中的个人介绍、截图与 TRAE Session ID 需本人补齐；演示视频已换成连续操作录屏（带字幕，无配音）。**本文件记录的是本机真实执行结果，未执行的动作明确标注为未执行。**

## 一、发布信息

| 项 | 值 |
|---|---|
| 版本 | `1.0.0-rc.1`（`package.json`、`package-lock.json`、设置页、SARIF 工具版本一致） |
| 基线提交 | `7daf298 feat(v0.2.1-pages): …` |
| 工作区状态 | 有未提交修改与新文件，**尚未 commit、尚未 push** |
| 公开体验地址 | https://abzzyyxcpht.github.io/vibelens/ |
| 开源仓库 | https://github.com/abzzyyxcpht/vibelens |
| 部署方式 | GitHub Actions `Deploy VibeLens to GitHub Pages`：`npm ci` → `npm run build` → 复制 `404.html` → `.nojekyll` → 上传 `dist` |

## 二、质量门（2026-12-15 本机实测）

| 命令 | 结果 | 关键读数 |
|---|---|---|
| `npx tsc --noEmit` | 通过，exit 0 | 0 类型错误 |
| `npm test` | 通过，exit 0 | **35 个测试文件 / 201 条测试全部通过**，0 失败 |
| `npm run build` | 通过，exit 0 | 构建成功，主包 735.51 kB（gzip 251.20 kB） |
| `npm run audit:samples` | PASS，exit 0 | 4 个样本解析 0 失败；saas 7 缺陷 / ghpages 25 / xss 9 / ai-research 10 |
| `npm run audit:self` | PASS，exit 0 | 188 文件、193 节点、684 边、48 规则、0 阻断、就绪分 100 |
| SARIF 官方 Schema 校验 | 通过 | 用官方 `sarif-2.1.0.json` + ajv 校验 saas、ai-research 与空项目，全部 `schemaValid=true` |

样本审计明细（真实输出）：

```text
saas-ops-console      files=15 parsed=15 errors=0 graph=22/20 findings=7  (blocker 6, warning 1)
ghpages-hollow-launch files=11 parsed=11 errors=0 graph=19/19 findings=25 (blocker 3, warning 21, missing 1)
xss-coupling-lab      files=12 parsed=12 errors=0 graph=16/16 findings=9  (blocker 5, warning 4) scc=1
ai-research-backend   files=11 parsed=11 errors=0 graph=19/15 findings=10 (blocker 7, warning 3)
```

## 三、本轮实际改动

### 代码

- `src/core/health/sarif.ts`：工具版本 `1.0.0-rc.1`；`informationUri` 指向真实仓库；`artifactLocation.uri` 分段 `encodeURIComponent`；接口类型放宽为 `string`。
- `src/core/graph/mermaid.ts`：标签转义 `& < > "` 与换行；新增 `totalFileCount` / `totalEdgeCount`；裁剪时插入 `%% 已裁剪…非完整架构` 注释。
- `src/core/compiler/contextCapsule.ts`：新增 `escapeXmlText`；Claude 格式所有动态文本先脱敏再转义，防标签注入。
- `src/core/providers/endpointProbe.ts`（新增）：外部接口探针迁出组件层，只读单次 GET、无 body、四态判定。
- `src/components/EndpointProbe.tsx`：改为只管理 UI 状态，网络请求委托 core。
- `src/components/RepairAgentPanel.tsx`：护栏压测按真实拦截 / 放行数提示，不再硬编码「全部拦截」；新增「角色为任务规划，非 AI 已执行」说明。
- `src/components/ContextCapsuleOverlay.tsx`：注明 Token 为本地确定性估算，非模型实际计量。
- `src/components/CommandPalette.tsx` / `src/components/GraphView.tsx`：Mermaid 复制提示标注裁剪比例与「非完整架构」。
- `src/components/SettingsOverlay.tsx`、`package.json`、`package-lock.json`、`start-vibelens-desktop.cmd`：版本与服务版本一致。
- `src/styles/repair-agent.css`：新增 `.agent-hud-note`（color 与 background 同规则）。

### 测试

- `tests/sarif-export.test.ts`：版本、仓库 URI、特殊路径编码、空项目确定性。
- `tests/mermaid-dsm.test.ts`：转义字符、裁剪注释与总数、非完整架构提示。
- `tests/context-capsule-formats.test.ts`：Claude XML 注入转义。
- `tests/proxy.test.ts`：外部接口探针四种结果、单次 GET、无 body。

### 文档

- `docs/SPEC.md`：新增 19.11 发布候选收官契约。
- `docs/competition-submission.md`：测试数更新为 35 / 201，并注明 SARIF Schema 校验。
- `README.md`：测试数更新为 35 / 201。
- `docs/submission/`：新增 9 份提交材料。

## 四、安全与隐私审计

| 检查项 | 结果 |
|---|---|
| 源码是否上传 | 未发现。解析、建图、审计、冲击波、契约、沙盒复检均在 Worker / 本地进程完成 |
| 网络请求位置 | `core/ingest/github.ts`（用户点击读取公开仓库）、`core/supply/*`（仅包名与版本）、`core/deepAudit/client.ts`（同源代理）、`core/providers/agentClient.ts`（用户配置的模型）、`core/providers/endpointProbe.ts`（用户点击的单次 GET） |
| 组件层网络请求 | 已清零；`EndpointProbe` 不再直接 `fetch` |
| 密钥处理 | 深诊 Key 仅服务端环境变量；前端不读取不回显；SARIF / 契约 / 上下文包均做脱敏 |
| localStorage | 主题、密度、字号、动效、视图、抽屉宽度、风险排序、工作区历史、模型配置 |
| sessionStorage / localStorage 密钥 | 模型 Key 默认仅 sessionStorage；仅用户显式「记住密钥」才写入 localStorage，可一键清除 |
| IndexedDB | `vibelens-health` 存快照 / 历史 / 修复会话（文件路径、哈希、计数、契约状态，不存完整源码）；`vibelens-supply` 为 24h 供应链缓存 |
| 遥测 / 错误上报 | 无 |
| 示例与真实隔离 | 样本走同一分析链路；供应链预览与模拟推演不写快照 |
| 导出安全 | SARIF / Mermaid / 上下文包 / 契约均不含明文密钥；Claude XML 已做注入转义 |
| 断网可用 | Layer 0 全链路无需网络；供应链与深诊失败静默降级 |

## 五、体验与兼容验证

- 本地预览 `http://127.0.0.1:4173`：首屏渲染正常，载入样本「01 SaaS 运营台」后状态栏显示文件 15 / 依赖 20 / 缺陷 7 / 就绪分 64（此时供应链仍在核验）。
- 联网供应链核验（2026-12-17 实测）：SaaS 样本约 9 秒核验完成，风险中心变为 9 条发现 / 8 阻断、就绪分 63；科研样本为 14 条发现 / 9 阻断。上面的 `audit:samples` 明细是不联网的规则审计结果，两者口径不同，对外写数字时要注明是哪一种。
- 风险中心：点击阻断缺陷可查看 CWE、路径、行号、证据、建议与影响范围。
- 上下文手术包：三种目标格式可切换，展示 Markdown 与 Token 压缩统计。
- SARIF 导出：命令面板可执行并出现成功提示。
- 主题：浅色 / 深色切换生效，`data-theme` 与背景色同步变化。
- 控制台：上述操作过程中 0 error。
- 横向溢出与对比度：2026-12-17 用 `python scripts/check-workspace-ui.py --production` 在当前构建上重跑，1920 / 1440 / 1280 / 375 × 深浅两主题共 224 个状态、17,888 个文字采样，溢出 0、对比度违例 0（最低 4.86:1）、浏览器报错 0。

## 六、未完成 / 需本人处理

- [ ] 个人信息：学校、专业、年级、真实经历（`personal-introduction-template.md`）。
- [ ] `docs/screenshots/flagship-delivery/` 的 28 张图仍是 12-11 至 12-13 的界面（README 在用）。发帖要用的五张已按 rc.1 重拍，在 `docs/submission/screenshots/`（overview / dsm-matrix / risk-inbox / repair-agent / context-capsule，2026-12-17）。
- [x] 演示视频已生成：`docs/submission/video/vibelens-demo-1.0.0-rc.1.mp4`（1 分 59 秒 / 1920×1080 / 25 fps / 无音轨 / 约 12 MB）。它是 `scripts/record-demo.py` 录的连续操作录屏：真实操作当前构建，带可见光标与底部字幕，无剪接，字幕数字全部从界面现读。此前的合成片（`scripts/render-demo-video.py`，真实截图 + 系统合成配音）已被替换，需要时可用该脚本重新生成。
- [ ] 可选：按 `video/captions.txt` 录一条本人配音合进录屏。
- [ ] ≥3 个真实 TRAE Session ID 与对应截图（`trae-evidence-checklist.md`）。
- [ ] 1280×720、1440×900、375×812 的人工目视复测（自动化扫描已覆盖，见第五节；人眼过一遍仍需本人完成）。
- [ ] GitHub Actions 本次提交后的实际运行结果与线上 SPA 刷新验证（本轮仅确认根页 HTTP 200）。
- [x] `release/VibeLens-1.0.0-rc.1-portable.exe` 与 `VibeLens-1.0.0-rc.1-setup.exe` 已于 2026-12-17 从当前源码打包。
- [x] `release/VibeLens.html` 单文件版已于 2026-12-17 按 rc.1 重建（1,599,992 字节）。
- [ ] 是否 commit / push 需本人确认，本轮未执行。

## 七、建议提交信息（待确认后使用）

```text
chore(release): 发布候选 1.0.0-rc.1 — SARIF/Mermaid/上下文包合规收口与提交材料

- SARIF 2.1.0：真实仓库信息、路径 URI 编码、官方 Schema 校验通过
- Mermaid：特殊字符转义、裁剪注释与总数、复制提示标注非完整架构
- Claude 上下文包：XML 文本先脱敏再转义，阻断标签注入
- 护栏压测与多智能体提示改为真实统计，明确任务规划非 AI 执行
- 外部接口探针迁至 core/providers，组件层不再发起网络请求
- 版本统一 1.0.0-rc.1，新增 docs/submission 提交材料
- 测试 35 文件 / 201 条通过；tsc / build / audit:samples / audit:self 全绿
```

## 八、发布判断

- **代码与质量门**：达到 Release Candidate 标准，无阻断缺陷。
- **参赛提交**：尚缺个人信息、截图与 TRAE 证明；演示视频已生成，属于材料补齐而非代码阻断。
- **线上地址**：可访问根页；最终提交前需按第六节复验 SPA 刷新与本次构建的部署结果。
