# TRAE 开发证明清单

> 硬性要求：截图与 Session ID 必须来自**真实的 TRAE 会话**。本文件只提供待填清单与核对方法，**不包含任何已生成的 Session ID**；无法确认的记录一律留空，禁止编造、拼接或使用其他工具的截图冒充。

## 一、需要准备的数量

- 关键开发步骤截图：**≥ 3 张**（建议 6 张）
- 关键任务 Session ID：**≥ 3 个**（建议与截图一一对应）

## 二、Session ID 记录表（待本人填写）

| 序号 | 开发任务 | Session ID | 截图文件名 | 可核对的产出 |
|---|---|---|---|---|
| 1 | 项目初始化与端侧 AST / 架构图骨架 | `[请填写 Session ID]` | `[请填写截图文件名]` | `src/core/analyze.ts`、`src/core/graph/*` |
| 2 | 48 条规则与冲击波 / 修复契约 | `[请填写 Session ID]` | `[请填写截图文件名]` | `src/core/audit/rules/*`、`src/core/compiler/*` |
| 3 | 修复工作台、护栏防火墙与压测 | `[请填写 Session ID]` | `[请填写截图文件名]` | `src/core/agent/*`、`src/components/RepairAgentPanel.tsx` |
| 4 | SARIF 2.1.0 / Mermaid / DSM / 上下文手术包 | `[请填写 Session ID]` | `[请填写截图文件名]` | `src/core/health/sarif.ts`、`src/core/graph/mermaid.ts`、`src/core/compiler/contextCapsule.ts` |
| 5 | 发布候选收尾、测试与提交材料 | `[请填写 Session ID]` | `[请填写截图文件名]` | `tests/*`、`docs/submission/*` |

## 三、截图拍摄要求

- [ ] 截图需包含 TRAE 界面本身（会话标题、任务输入或执行过程），不能只截最终代码。
- [ ] 每张截图能看清是哪个任务、改动了哪些文件或产出了什么结果。
- [ ] 与 Session ID 一一对应，文件名建议 `trae-session-01.png` 形式。
- [ ] 不含手机号、邮箱、身份证、学校账号等隐私信息；必要时打码，但不要遮挡 Session ID。
- [ ] 不使用深色滤镜、不拼接、不添加伪造的时间戳。
- [ ] 图片存放在 `docs/submission/trae-evidence/`（需新建目录）或比赛平台指定位置。

## 四、Session ID 获取方式

1. 打开 TRAE，进入对应历史会话。
2. 在会话详情 / 分享 / 任务信息中查找会话标识（不同版本入口名称可能为 Session ID、会话 ID 或任务 ID）。
3. 复制原始字符串，粘贴到上表，不要改写大小写或截断。
4. 若当前 TRAE 版本不展示 Session ID，保留 `[请填写 Session ID]` 并说明「当前版本未展示会话 ID」，不要自造。

## 五、与作品的对应关系（便于评委核对）

| 能力 | 仓库证据 |
|---|---|
| 端侧 AST 与四层架构 | `src/core/parsers/parser.worker.ts`、`src/core/parsers/workerClient.ts`、`src/core/graph/layers.ts` |
| 48 条规则与 CWE | `src/core/audit/rules/`、`src/core/registry.ts` |
| 冲击波与冻结白名单 | `src/core/graph/blastRadius.ts`、`src/core/compiler/traeSolo.ts` |
| 护栏防火墙与压测 | `src/core/agent/patchEngine.ts`、`src/core/agent/handoff.ts` |
| SARIF / Mermaid / 上下文包 | `src/core/health/sarif.ts`、`src/core/graph/mermaid.ts`、`src/core/compiler/contextCapsule.ts` |
| 质量门禁 | `package.json` 脚本、`tests/` 35 个测试文件 |

路径以仓库实际文件为准（2026-12-17 逐项核对）；发帖文案里的「仓库里能对上的证据」表格必须与本表一致。

## 六、提交前自检

- [ ] 至少 3 个真实 Session ID 已填写。
- [ ] 至少 3 张截图与 Session ID 对应。
- [ ] 截图中无隐私信息、无其他项目敏感内容。
- [ ] 未使用任何生成的假 Session ID。
- [ ] 已在 `release-checklist.md` 中勾选该项完成。
