import { aggregateBlastRadius } from '../graph/blastRadius';
import { recommendCycleBreaks } from '../graph/cycleBreak';
import type {
  ArchitectureGraph,
  CompiledContract,
  ContractCompileInput,
  ContractTargetCompiler,
  Finding,
  LayerId,
  SourceKind,
} from '../types';
import { LAYER_LABEL, SEVERITY_LABEL } from '../types';
import { fnv1a } from '../utils/hash';
import { isConfigPath } from '../utils/path';

const SEVERITY_RANK: Record<Finding['severity'], number> = { blocker: 0, warning: 1, missing: 2 };
const LAYER_PRIORITY: Record<LayerId, number> = { external: 0, data: 1, logic: 2, ui: 3 };

const SOURCE_LABEL: Record<SourceKind, string> = {
  snippet: '本地粘贴片段',
  sample: '内置样本',
  folder: '本地文件夹',
  zip: 'ZIP 压缩包',
  github: '公开 GitHub 仓库',
};

const ORIGIN_LABEL: Record<Finding['origin'], string> = {
  static: 'AST 规则',
  supply: '供应链雷达',
  semantic: 'AI 语义深诊',
};

function cell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

function codeSpan(value: string): string {
  const safe = value.replace(/`/g, "'");
  return `\`${safe}\``;
}

function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort(
    (a, b) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
      a.file.localeCompare(b.file) ||
      a.line - b.line ||
      a.ruleId.localeCompare(b.ruleId),
  );
}

function targetPriority(graph: ArchitectureGraph, path: string): number {
  if (isConfigPath(path)) return -1;
  const node = graph.nodes.find((item) => item.kind === 'file' && item.path === path);
  return node ? LAYER_PRIORITY[node.layer] : 4;
}

function categoryGuard(findings: Finding[], category: Finding['category']): boolean {
  return findings.some((finding) => finding.category === category);
}

function buildSpec(input: ContractCompileInput, contractId: string, scope: ReturnType<typeof aggregateBlastRadius>): string {
  const findings = sortFindings(input.findings);
  const filesByPath = new Map(input.files.map((file) => [file.path, file]));
  const nodesByPath = new Map(input.graph.nodes.filter((node) => node.kind === 'file').map((node) => [node.path, node]));
  const totalLoc = input.files.reduce((sum, file) => sum + file.content.split('\n').length, 0);
  const blockers = findings.filter((finding) => finding.severity === 'blocker').length;
  const byFile = new Map<string, Finding[]>();
  for (const finding of findings) {
    const list = byFile.get(finding.file) ?? [];
    list.push(finding);
    byFile.set(finding.file, list);
  }

  const orderedTargets = [...scope.targets].sort(
    (a, b) => targetPriority(input.graph, a.path) - targetPriority(input.graph, b.path) || a.path.localeCompare(b.path),
  );

  const targetRows = orderedTargets
    .map((target, index) => {
      const node = nodesByPath.get(target.path);
      const loc = node?.loc ?? filesByPath.get(target.path)?.content.split('\n').length ?? 0;
      const layer = node ? LAYER_LABEL[node.layer] : '配置';
      return `| ${index + 1} | ${codeSpan(target.path)} | ${layer} | ${loc} | ${cell(target.reason)} | ${target.findingIds.length} |`;
    })
    .join('\n');

  const frozenRows = scope.frozen
    .map((item) => `| ${codeSpan(item.path)} | ${cell(item.reason)} | ${item.depth} |`)
    .join('\n');

  const targetPaths = new Set(scope.targets.map((target) => target.path));
  const relevantCycleBreaks = recommendCycleBreaks(input.graph).filter(
    (rec) => rec.cycleFiles.some((file) => targetPaths.has(file)),
  );
  const cycleBreakBlock =
    relevantCycleBreaks.length > 0
      ? [
          '## 2.1 推荐拆环边界（由 Tarjan SCC 与图推演确定）',
          '',
          '| 优先断开导入 | 行号 | 环变化 | 理由 | 解耦动作 |',
          '|---|---|---|---|---|',
          ...relevantCycleBreaks.map(
            (rec) =>
              `| ${codeSpan(rec.fromPath)} → ${codeSpan(rec.toPath)} | L${rec.line} | ${rec.cycleDelta} | ${cell(rec.reason)} | ${cell(rec.action)} |`,
          ),
          '',
        ].join('\n')
      : '';

  const evidence = [...byFile.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([path, list]) => {
      const body = list
        .map((finding, index) => {
          return [
            `${index + 1}. **${finding.ruleId} · ${finding.cwe} · ${SEVERITY_LABEL[finding.severity]} · ${ORIGIN_LABEL[finding.origin]}** ${finding.title}（L${finding.line}）`,
            '',
            `    ${finding.excerpt.replace(/\r?\n/g, ' ')}`,
            '',
            `   - 依据：${finding.detail}`,
            `   - 动作：${finding.suggestion}`,
          ].join('\n');
        })
        .join('\n\n');
      return `### ${codeSpan(path)}\n\n${body}`;
    })
    .join('\n\n');

  const orderRows = orderedTargets
    .map((target, index) => {
      const related = (byFile.get(target.path) ?? []).map((finding) => finding.ruleId);
      const action = related.length > 0 ? `修复 ${[...new Set(related)].join(' / ')}` : '同步导出符号契约';
      return `| ${index + 1} | ${codeSpan(target.path)} | ${action} |`;
    })
    .join('\n');

  const ruleList = [...new Set(findings.filter((finding) => finding.origin === 'static').map((finding) => finding.ruleId))]
    .sort()
    .join(', ');
  const supplyFindings = findings.filter((finding) => finding.origin === 'supply' && finding.supply);
  const semanticFindings = findings.filter((finding) => finding.origin === 'semantic');
  const supplyRows = supplyFindings
    .map((finding) => {
      const supply = finding.supply;
      if (!supply) return '';
      const handle = supply.safeVersion ?? supply.latestVersion ?? '不可自动确定';
      return `| ${codeSpan(supply.packageName)} | ${cell(supply.requestedVersion)} | ${cell(supply.resolvedVersion ?? '-')} | ${cell(handle)} | ${cell(supply.licenses.join(' / ') || '-')} | ${supply.vulnerabilities.length} |`;
    })
    .filter(Boolean)
    .join('\n');
  const semanticBlock =
    semanticFindings.length > 0 || input.semantic
      ? [
          '## 4.1 语义深诊结论（AI）',
          '',
          input.semantic?.model ? `> 模型：${input.semantic.model} · 结构化结论已并入本契约，禁止在聊天中二次发挥。` : '> 语义结论来自服务端代理。',
          '',
          ...semanticFindings.map(
            (finding) =>
              `- **${finding.ruleId} · ${finding.cwe} · ${SEVERITY_LABEL[finding.severity]}** ${finding.title}（${codeSpan(finding.file)}:${finding.line}）\n  - 语义依据：${finding.detail}\n  - 手术动作：${finding.suggestion}`,
          ),
          ...(input.semantic?.contractHints ?? []).map((hint) => `- 契约提示：${hint}`),
          '',
        ].join('\n')
      : '';

  return `# TRAE SOLO 修复契约 — ${input.projectLabel}

> 契约 ID：${codeSpan(contractId)}
> 来源：${SOURCE_LABEL[input.sourceKind]} · 编译器：码镜 VibeLens / trae-solo v1
> Layer 0 确定性产物${input.semantic ? ' + 服务端语义深诊' : ''}；基线：${input.files.length} 文件 / ${totalLoc} 行 / ${input.graph.edges.length} 条依赖边 / ${input.graph.cycleComponentCount} 个 SCC（${input.graph.cycleFileCount} 个环内文件）

## 1. 执行边界（硬约束）

- 只允许修改 §2 列出的手术靶点；其余文件一律禁止写入、重命名、删除、格式化。
- 禁止新增运行时依赖（§3.1 的供应链替换除外，且必须记录替换理由）。
- 禁止顺手重构、改名、调整目录、升级框架版本。
- 若修复必须触碰冻结白名单，立即停止并向用户报告，不得自行扩大范围。
- 每完成一个靶点，执行 §6 验收；未通过不得继续下一个靶点。

## 2. 手术靶点（允许修改）

| # | 文件 | 图层 | LOC | 依据 | 关联缺陷 |
|---|---|---|---|---|---|
${targetRows || '| - | - | - | - | 无 | 0 |'}

${cycleBreakBlock}## 3. 冻结白名单（严禁改动）

| 文件 | 冻结理由 | 深度 |
|---|---|---|
${frozenRows || '| - | 无 | - |'}

## 3.1 供应链修复指令

${
  supplyRows
    ? `| 包 | 请求版本 | 解析版本 | 安全版本 / 最新版 | 许可证 | 漏洞数 |\n|---|---|---|---|---|---|\n${supplyRows}\n\n- 修复必须落在依赖清单；除非冻结清单另有说明，不得改 import 该包的业务源码。\n- 幽灵包 / Slopsquatting：从清单与 import 中移除，不得用同名替代。`
    : '本次契约未包含供应链缺陷。'
}

## 4. 缺陷证据（已脱敏）

${evidence || '无'}

${semanticBlock}

## 5. 修复顺序

| 顺序 | 文件 | 动作 |
|---|---|---|
${orderRows || '| - | - | - |'}

## 6. 验收标准（全部必须通过）

1. \`npm run build\` 退出码为 0；若存在 \`tsconfig.json\`，\`npx tsc --noEmit\` 退出码为 0。
2. 静态规则复扫命中必须为 0：${codeSpan(ruleList || '无')}。
3. 供应链复扫：OSV / deps.dev 不得再返回本次 SUP 缺陷；幽灵包必须从清单消失。
4. 语义深诊复扫：同一文件 / 行号 / 标题不得再次出现（若已配置代理）。
5. 冻结白名单文件的 \`git diff\` 必须为空；手术靶点之外不得出现任何改动。
6. 不得新增运行时依赖；\`package.json\` 的 dependencies 保持不变（§3.1 明确替换除外）。
7. 修复后重新执行本工作台的扫描，冲击指数不得高于基线 ${scope.maxScore}。
8. 人工验证：缺陷行号对应的运行时路径可正常走通，页面无白屏、无 404、无控制台异常。

## 7. 回滚协议

\`\`\`bash
git status --porcelain
git diff --stat
# 如需回滚全部靶点：
git checkout -- ${orderedTargets.map((target) => `'${target.path.replace(/'/g, "'\\''")}'`).join(' ') || '<target-path>'}
\`\`\`

回滚后必须重新执行 §6 第 1、2 条，确认基线恢复。禁止使用 \`git reset --hard\` 覆盖用户未提交的其他改动。

---
缺陷总数 ${findings.length}（阻断 ${blockers}）· 手术靶点 ${scope.targets.length} · 冻结 ${scope.frozen.length} · 最高冲击指数 ${scope.maxScore} · 供应链 ${supplyFindings.length} · 语义 ${semanticFindings.length}
`;
}

function buildGuard(input: ContractCompileInput, contractId: string, scope: ReturnType<typeof aggregateBlastRadius>): string {
  const findings = input.findings;
  const allowed = scope.targets.map((target) => `  - ${codeSpan(target.path)}`).join('\n');
  const frozen = scope.frozen.map((item) => `  - ${codeSpan(item.path)}`).join('\n');
  const sections: string[] = [];

  sections.push(`# vibe-guard

> 契约 ID：${codeSpan(contractId)} · 由码镜 VibeLens 生成 · 与 \`vibe-fix-spec.md\` 配套使用

## 1. 改动范围

- 只允许修改：
${allowed || '  - 无'}
- 严禁修改、重命名、删除、格式化：
${frozen || '  - 无'}
- 需要扩大范围时停止执行，向用户说明原因并重新生成契约。

## 2. 禁止写法（所有靶点生效）
`);

  if (categoryGuard(findings, 'secret') || categoryGuard(findings, 'permission')) {
    sections.push(`- 禁止在前端源码中出现任何明文密钥、Token、私钥、service_role key。
- 禁止把权限判断建立在 localStorage / sessionStorage 的角色字段上。
- 密钥只能通过 \`import.meta.env.VITE_*\` 读取公开配置；敏感调用必须留在服务端。
`);
  }
  if (categoryGuard(findings, 'xss')) {
    sections.push(`- 禁止 \`dangerouslySetInnerHTML\`、\`innerHTML\`、\`outerHTML\`、\`insertAdjacentHTML\`、\`document.write\`。
- 禁止 \`eval\`、\`new Function\`、\`javascript:\` 链接。
- \`postMessage\` 禁止使用 \`*\` 作为 targetOrigin；接收侧必须校验 origin。
- 新窗口链接必须带 \`rel="noopener noreferrer"\`。
`);
  }
  if (categoryGuard(findings, 'deploy')) {
    sections.push(`- \`base\` 必须为 \`'./'\`；禁止绝对资源路径（\`/\` 开头）。
- 浏览器代码禁止读取 \`process.env\`，统一使用 \`import.meta.env\`。
- 禁止在 \`src/**\` 引入 \`fs\`、\`path\`、\`node:*\` 等 Node 内置模块。
- 纯静态托管的路由必须显式处理 basename 或使用 HashRouter。
`);
  }
  if (categoryGuard(findings, 'hollow')) {
    sections.push(`- 禁止用 TODO / Coming soon / 空事件处理器 / 静态 mock 数据冒充已实现功能。
- 禁止保留直接抛 \`Not implemented\` 的导出函数；无法实现时移除入口。
`);
  }
  if (categoryGuard(findings, 'dependency')) {
    sections.push(`- 禁止新增未在依赖清单中锁定的包；禁止未核验的 AI 生成包名。
- 升级依赖必须使用 §3.1 给出的安全版本或更高版本，不得降级。
- GPL / AGPL 依赖不得直接进入闭源商业包；无法替换时必须停止并报告。
`);
  }
  if (findings.some((finding) => finding.origin === 'semantic')) {
    sections.push(`- 语义深诊结论必须逐条对应文件与行号；不得把模型推测当作事实扩散到冻结文件。
- 涉及价格、权限、会话的修复必须在服务端或边界层完成，前端只能做展示与校验提示。
`);
  }
  if (categoryGuard(findings, 'visual')) {
    sections.push(`- 圆角只能使用 2px / 3px / 4px，禁止胶囊按钮。
- 禁止紫蓝渐变、毛玻璃、重阴影、Emoji、营销口号。
- 数值与行号使用等宽数字；风险色只用于风险语义。
`);
  }

  sections.push(`## 3. 必须写法
- 修复必须可解释：每个改动对应契约 §4 中至少一条缺陷证据。
- 新增错误处理只覆盖真实边界（网络、用户输入、外部服务），不做防御式噪声。
- 删除代码优先于新增抽象；不得为一次性修复新增工具函数层。
- 提交信息必须引用契约 ID 与规则 ID。

## 4. 交付检查

- [ ] \`npm run build\` 通过。
- [ ] 冻结文件 \`git diff\` 为空。
- [ ] 修复规则复扫 0 命中。
- [ ] 无新增运行时依赖。
- [ ] 页面在目标部署路径可加载，无 404 / 白屏 / 控制台异常。
- [ ] 契约中的冲击指数未升高。

违反以上任一条，视为修复未完成。
`);

  return sections.join('\n');
}

export const traeSoloCompiler: ContractTargetCompiler = {
  id: 'contract.trae-solo',
  label: 'TRAE SOLO',
  compile(input) {
    const findings = sortFindings(input.findings);
    if (findings.length === 0) throw new Error('至少勾选一条缺陷才能编译契约');

    const scope = aggregateBlastRadius(findings, input.graph, input.files);
    const contentByPath = new Map(input.files.map((file) => [file.path, file.content]));
    const hashParts = [
      ...findings.map((finding) => finding.id).sort(),
      ...scope.targets.map((target) => `${target.path}:${fnv1a(contentByPath.get(target.path) ?? '')}`).sort(),
      input.semantic?.skillMarkdown ?? '',
      ...(input.semantic?.contractHints ?? []),
    ];
    const contractId = `TRS-${fnv1a(hashParts.join('|')).toUpperCase()}`;

    const specPath = '.trae/specs/vibe-fix-spec.md';
    const rulesPath = '.trae/rules/vibe-guard.md';
    const skillPath = '.trae/skills/vibe-project-skill.md';
    const artifacts = [
      { path: specPath, content: buildSpec(input, contractId, scope) },
      { path: rulesPath, content: buildGuard(input, contractId, scope) },
    ];
    if (input.semantic?.skillMarkdown.trim()) {
      artifacts.push({ path: skillPath, content: `${input.semantic.skillMarkdown.trim()}\n` });
    }

    return {
      targetId: this.id,
      label: this.label,
      contractId,
      specPath,
      rulesPath,
      ...(artifacts.some((artifact) => artifact.path === skillPath) ? { skillPath } : {}),
      artifacts,
      summary: {
        findings: findings.length,
        targets: scope.targets.length,
        frozen: scope.frozen.length,
        score: scope.maxScore,
      },
    };
  },
};

export function compilerFileName(contractId: string): string {
  return `vibelens-trae-${contractId.toLowerCase()}.zip`;
}

export type TraePromptMode = 'workspace' | 'standalone';

/**
 * 生成面向 TRAE Builder / TRAE SOLO 的直接执行指令：
 * - workspace：已将 .trae/ 写入或解压到仓库，让 TRAE 按规范文件执行。
 * - standalone：未写入 .trae/，把关键边界、靶点与验收条款浓缩为自包含指令直接粘贴。
 */
export function buildTraePrompt(
  contract: Pick<CompiledContract, 'contractId' | 'specPath' | 'rulesPath' | 'skillPath' | 'summary'>,
  scope: { targets: { path: string }[]; frozen: { path: string }[] },
  findings: Finding[],
  mode: TraePromptMode = 'workspace',
): string {
  const targetList = scope.targets.map((item) => `- ${codeSpan(item.path)}`).join('\n') || '- 无';
  const frozenList = scope.frozen.map((item) => `- ${codeSpan(item.path)}`).join('\n') || '- 无';

  if (mode === 'workspace') {
    const filesLine = [contract.specPath, contract.rulesPath, contract.skillPath]
      .filter(Boolean)
      .map((item) => codeSpan(item!))
      .join('、');
    return [
      `请严格遵循码镜 VibeLens 生成的修复契约 ${codeSpan(contract.contractId)} 执行手术级修复：`,
      '',
      `1. 先完整阅读 ${filesLine}，按 §5 顺序逐个处理手术靶点。`,
      `2. 硬性修改边界：只允许改动以下 ${scope.targets.length} 个靶点文件，其余文件（含 ${scope.frozen.length} 个冻结白名单文件）严禁写入、重命名或格式化：`,
      targetList,
      '3. 若修复必须触碰冻结文件或新增依赖，立即停止并向我说明原因，不要自行扩大修改范围。',
      '4. 每完成一个靶点运行构建与类型检查；全部完成后按 §6 逐条汇报验收结果，并输出 `git diff --stat` 确认冻结文件零改动。',
    ].join('\n');
  }

  const orderedFindings = sortFindings(findings).slice(0, 12);
  const evidenceLines = orderedFindings
    .map(
      (item, index) =>
        `${index + 1}. [${item.ruleId} / ${item.cwe}] ${codeSpan(`${item.file}:${item.line}`)} ${item.title} — ${item.suggestion}`,
    )
    .join('\n');

  return [
    `请以手术级边界执行码镜 VibeLens 修复契约 ${codeSpan(contract.contractId)}（共 ${contract.summary.findings} 条缺陷，冲击指数 ${contract.summary.score}）：`,
    '',
    `## 允许修改（仅限这 ${scope.targets.length} 个文件）`,
    targetList,
    '',
    `## 绝对冻结（严禁改动、重命名或格式化，共 ${scope.frozen.length} 个文件）`,
    frozenList,
    '',
    '## 待修复证据与动作',
    evidenceLines || '无',
    '',
    '## 验收要求',
    '- 不新增运行时依赖，不顺手重构无关代码；若必须触碰冻结文件立即停止并汇报。',
    '- 修复后运行构建 / 类型检查，并给出 `git diff --stat` 证明冻结文件未被改动。',
  ].join('\n');
}
