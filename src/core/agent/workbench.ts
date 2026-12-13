import { estimateTokens } from '../compiler/contextCapsule';
import type { ArchitectureGraph, Finding, SourceFile } from '../types';
import type { ValidatedAgentPatch, VisualDiffRow } from './patchEngine';

export type AgentExecutionMode = 'plan' | 'review' | 'auto';

export interface ExecutionModeSpec {
  id: AgentExecutionMode;
  label: string;
  short: string;
  description: string;
}

export const AGENT_EXECUTION_MODES: ExecutionModeSpec[] = [
  {
    id: 'plan',
    label: '审慎规划',
    short: 'Plan',
    description: '只做根因分析、影响定界与改造规划，不直接生成变更队列。',
  },
  {
    id: 'review',
    label: '审阅后应用',
    short: 'Review',
    description: '生成补丁并通过护栏防火墙校验，在右侧分屏 Diff 审查后手动批准应用。',
  },
  {
    id: 'auto',
    label: '沙盒自修复扫',
    short: 'Auto',
    description: '自动应用所有守界通过的最小补丁并触发真实 AST + 冻结哈希复扫闭环。',
  },
];

export interface SlashCommandSpec {
  command: string;
  label: string;
  description: string;
  prompt: string;
  kind: 'prompt' | 'action';
  actionId?: 'compile-contract' | 'open-capsule' | 'open-model' | 'clear-session' | 'run-guard-probe';
}

export const AGENT_SLASH_COMMANDS: SlashCommandSpec[] = [
  {
    command: '/fix',
    label: '生成可视化补丁',
    description: '针对当前选中靶点生成最小安全补丁并经护栏防火墙校验',
    prompt: '为当前选中的风险生成最小可视化补丁，并列出每处改动的守界依据。',
    kind: 'prompt',
  },
  {
    command: '/audit',
    label: '攻击面与影响深挖',
    description: '追踪当前风险的上下游传播路径与高风险入口链路',
    prompt: '分析当前选中风险的攻击路径、影响文件与需要人工重构的关键位置。',
    kind: 'prompt',
  },
  {
    command: '/decouple',
    label: '循环依赖拆环规划',
    description: '基于 Tarjan SCC 与依赖结构矩阵给出最小影响拆环步骤',
    prompt: '分析当前项目的循环依赖，给出最小影响拆环边与分步重构计划。',
    kind: 'prompt',
  },
  {
    command: '/guard',
    label: '冻结边界与护栏审查',
    description: '逐项解释冻结白名单及修改靶点为何不会破坏上游调用方',
    prompt: '说明哪些文件处于冻结白名单，并核对当前修改边界是否安全。',
    kind: 'prompt',
  },
  {
    command: '/verify',
    label: '生成验收与复扫清单',
    description: '输出面向当前风险与冻结基线的可执行验收与自检步骤',
    prompt: '对照当前修复边界输出逐项验收清单与复扫核验条件。',
    kind: 'prompt',
  },
  {
    command: '/probe',
    label: '护栏防火墙压测',
    description: '模拟越界冻结文件与危险代码回注，现场验证防火墙拦截（零源码改动）',
    prompt: '',
    kind: 'action',
    actionId: 'run-guard-probe',
  },
  {
    command: '/capsule',
    label: '打开 TRAE 上下文包',
    description: '生成当前靶点的精简 AST 上下文 Markdown 与 Token 压缩报告',
    prompt: '',
    kind: 'action',
    actionId: 'open-capsule',
  },
  {
    command: '/contract',
    label: '编译 TRAE 契约',
    description: '编译 7 项门禁校验的 TRAE SOLO 规范与只读护栏文档',
    prompt: '',
    kind: 'action',
    actionId: 'compile-contract',
  },
  {
    command: '/model',
    label: '切换模型供应商',
    description: '在设置中切换 DeepSeek / 豆包 / 千问 / Gemini / Claude / OpenAI / Ollama',
    prompt: '',
    kind: 'action',
    actionId: 'open-model',
  },
  {
    command: '/clear',
    label: '清空当前会话',
    description: '重置左侧对话记录与右侧待审变更列表，开启全新会话',
    prompt: '',
    kind: 'action',
    actionId: 'clear-session',
  },
];

export interface AgentToolStep {
  id: string;
  tool: string;
  argsSummary: string;
  status: 'ok' | 'warn' | 'blocked';
  durationMs: number;
  detail: string;
}

export interface SplitDiffPair {
  leftLine: number | null;
  leftText: string;
  leftKind: 'ctx' | 'del' | 'empty';
  rightLine: number | null;
  rightText: string;
  rightKind: 'ctx' | 'add' | 'empty';
}

/** 将统一行级 Diff 转换为双栏分屏（Side-by-Side）对照行，供右侧高阶审查器渲染。 */
export function buildSplitDiffPairs(rows: VisualDiffRow[]): SplitDiffPair[] {
  const pairs: SplitDiffPair[] = [];
  let i = 0;
  while (i < rows.length) {
    const current = rows[i];
    if (current.kind === 'ctx') {
      pairs.push({
        leftLine: current.lineNumber,
        leftText: current.text,
        leftKind: 'ctx',
        rightLine: current.lineNumber,
        rightText: current.text,
        rightKind: 'ctx',
      });
      i += 1;
      continue;
    }
    if (current.kind === 'del') {
      const next = rows[i + 1];
      if (next && next.kind === 'add') {
        pairs.push({
          leftLine: current.lineNumber,
          leftText: current.text,
          leftKind: 'del',
          rightLine: next.lineNumber,
          rightText: next.text,
          rightKind: 'add',
        });
        i += 2;
      } else {
        pairs.push({
          leftLine: current.lineNumber,
          leftText: current.text,
          leftKind: 'del',
          rightLine: null,
          rightText: '',
          rightKind: 'empty',
        });
        i += 1;
      }
      continue;
    }
    pairs.push({
      leftLine: null,
      leftText: '',
      leftKind: 'empty',
      rightLine: current.lineNumber,
      rightText: current.text,
      rightKind: 'add',
    });
    i += 1;
  }
  return pairs;
}

/** 导出所有已批准守界补丁为标准多文件统一差异（.patch），可直接供 git apply 使用。 */
export function buildCombinedUnifiedPatch(patches: ValidatedAgentPatch[]): string {
  const safe = patches.filter((item) => item.status === 'safe');
  if (safe.length === 0) return '';
  const blocks: string[] = [];
  for (const patch of safe) {
    const startLine = patch.diffRows[0]?.lineNumber ?? patch.line;
    const oldCount = patch.diffRows.filter((r) => r.kind === 'ctx' || r.kind === 'del').length;
    const newCount = patch.diffRows.filter((r) => r.kind === 'ctx' || r.kind === 'add').length;
    const header = [
      `# ${patch.ruleId}: ${patch.title}`,
      `--- a/${patch.file}`,
      `+++ b/${patch.file}`,
      `@@ -${startLine},${oldCount} +${startLine},${newCount} @@`,
    ];
    const body = patch.diffRows.map((row) => {
      const prefix = row.kind === 'del' ? '-' : row.kind === 'add' ? '+' : ' ';
      return `${prefix}${row.text}`;
    });
    blocks.push([...header, ...body].join('\n'));
  }
  return blocks.join('\n\n') + '\n';
}

/** 估算当前智能体会话的上下文 Token 占用与全仓压缩率。 */
export function computeAgentContextBudget(input: {
  files: SourceFile[];
  selectedFindings: Finding[];
  attachedPaths: string[];
  targetPaths: string[];
}): {
  fullTokens: number;
  activeTokens: number;
  savedPercent: number;
  attachedCount: number;
} {
  const fullTokens = input.files.reduce((sum, file) => sum + estimateTokens(file.content), 0);
  const fileByPath = new Map(input.files.map((item) => [item.path, item]));
  const contextSet = new Set<string>([...input.targetPaths, ...input.attachedPaths]);
  let activeTokens = 180; // 系统角色与护栏指令基础开销
  for (const finding of input.selectedFindings.slice(0, 8)) {
    activeTokens += estimateTokens(`${finding.ruleId} ${finding.title} ${finding.suggestion} ${finding.excerpt}`);
  }
  for (const path of contextSet) {
    const file = fileByPath.get(path);
    if (file) {
      // 仅对显式 @挂载 的文件计完整上下文，其余靶点按局部代码窗口计
      const slice = input.attachedPaths.includes(path)
        ? file.content.slice(0, 6000)
        : file.content.slice(0, 1200);
      activeTokens += estimateTokens(slice);
    }
  }
  const savedPercent =
    fullTokens <= 0
      ? 0
      : Math.max(0, Math.min(99, Math.round(((fullTokens - Math.min(fullTokens, activeTokens)) / fullTokens) * 100)));
  return {
    fullTokens,
    activeTokens,
    savedPercent,
    attachedCount: input.attachedPaths.length,
  };
}

/** 根据真实分析数据生成可展开核验的编码 Agent 工具调用轨迹。 */
export function buildRealToolTrace(input: {
  graph: ArchitectureGraph;
  filesCount: number;
  selectedFindings: Finding[];
  targetCount: number;
  frozenCount: number;
  patches: ValidatedAgentPatch[];
  modelInfo?: { label: string; latencyMs: number; fallback?: boolean };
  execMode: AgentExecutionMode;
}): AgentToolStep[] {
  const safeCount = input.patches.filter((p) => p.status === 'safe').length;
  const blockedCount = input.patches.length - safeCount;
  const steps: AgentToolStep[] = [
    {
      id: 'ast',
      tool: 'inspect_ast_graph',
      argsSummary: `files=${input.filesCount}, edges=${input.graph.edges.length}, scc=${input.graph.cycleComponentCount}`,
      status: 'ok',
      durationMs: Math.max(1, Math.round(input.filesCount * 0.2)),
      detail: `已读取 ${input.filesCount} 个源码节点、${input.graph.edges.length} 条依赖边与 ${input.graph.cycleComponentCount} 组循环分量。`,
    },
    {
      id: 'scope',
      tool: 'trace_blast_radius',
      argsSummary: `findings=${input.selectedFindings.length}, targets=${input.targetCount}, frozen=${input.frozenCount}`,
      status: 'ok',
      durationMs: 1,
      detail: `已锁定 ${input.targetCount} 个允许修改靶点与 ${input.frozenCount} 个只读冻结文件。`,
    },
  ];

  if (input.modelInfo) {
    steps.push({
      id: 'llm',
      tool: 'invoke_model',
      argsSummary: `model=${input.modelInfo.label}`,
      status: input.modelInfo.fallback ? 'warn' : 'ok',
      durationMs: input.modelInfo.latencyMs,
      detail: input.modelInfo.fallback
        ? '外部模型暂未连通，已自动切换至内置确定性修复引擎。'
        : `已通过 ${input.modelInfo.label} 完成推理并提取结构化变更方案。`,
    });
  }

  if (input.execMode !== 'plan') {
    steps.push({
      id: 'firewall',
      tool: 'guardrail_firewall',
      argsSummary: `safe=${safeCount}, blocked=${blockedCount}, mode=${input.execMode}`,
      status: blockedCount > 0 ? 'warn' : 'ok',
      durationMs: 1,
      detail:
        input.patches.length === 0
          ? '本轮未产出单行自动化补丁，已输出结构化重构指导。'
          : blockedCount > 0
            ? `护栏防火墙校验完成：${safeCount} 份守界通过，已拦截 ${blockedCount} 份越界或高危补丁。`
            : `护栏防火墙全部通过：${safeCount} 份补丁均位于允许靶点内且通过二次安全审计。`,
    });
  }

  return steps;
}

export function filterSlashCommands(query: string): SlashCommandSpec[] {
  const clean = query.trim().toLowerCase();
  if (!clean.startsWith('/')) return [];
  const needle = clean.slice(1);
  if (!needle) return AGENT_SLASH_COMMANDS;
  return AGENT_SLASH_COMMANDS.filter(
    (item) =>
      item.command.slice(1).includes(needle) ||
      item.label.toLowerCase().includes(needle) ||
      item.description.toLowerCase().includes(needle),
  );
}

export interface InlineDiffSegment {
  text: string;
  changed: boolean;
}

function tokenizeDiffLine(str: string): string[] {
  return str.match(/[A-Za-z0-9_$]+|\s+|[^\w\s]/g) ?? [];
}

/**
 * 确定性词法级行内差异（按标识符/标点/空白分词后裁剪公共前后缀）：
 * 避免如 False -> True 被切成 Fals / Tru，让单行变化片段在深石墨 Diff 面板中一目了然。
 */
export function computeInlineDiffSegments(
  before: string,
  after: string,
): { before: InlineDiffSegment[]; after: InlineDiffSegment[] } {
  if (before === after) {
    return {
      before: before ? [{ text: before, changed: false }] : [],
      after: after ? [{ text: after, changed: false }] : [],
    };
  }
  const leftTokens = tokenizeDiffLine(before);
  const rightTokens = tokenizeDiffLine(after);
  const maxPrefix = Math.min(leftTokens.length, rightTokens.length);
  let prefix = 0;
  while (prefix < maxPrefix && leftTokens[prefix] === rightTokens[prefix]) {
    prefix += 1;
  }
  let suffix = 0;
  const maxSuffix = Math.min(leftTokens.length - prefix, rightTokens.length - prefix);
  while (
    suffix < maxSuffix &&
    leftTokens[leftTokens.length - 1 - suffix] === rightTokens[rightTokens.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const build = (tokens: string[]): InlineDiffSegment[] => {
    const out: InlineDiffSegment[] = [];
    const midEnd = tokens.length - suffix;
    const preText = tokens.slice(0, prefix).join('');
    const midText = tokens.slice(prefix, midEnd).join('');
    const sufText = tokens.slice(midEnd).join('');
    if (preText) out.push({ text: preText, changed: false });
    if (midText) out.push({ text: midText, changed: true });
    if (sufText) out.push({ text: sufText, changed: false });
    return out;
  };

  return {
    before: build(leftTokens),
    after: build(rightTokens),
  };
}

/** 提取输入框末尾正在输入的 `@文件` 联想词（如 `"检查 @Comm"` -> `{ query: "Comm", start: 3 }`）。 */
export function extractActiveMention(input: string): { query: string; start: number } | null {
  const match = /(?:^|\s)@([^\s@]*)$/.exec(input);
  if (!match) return null;
  const token = match[0];
  const atOffset = token.lastIndexOf('@');
  return {
    query: match[1] ?? '',
    start: match.index + atOffset,
  };
}

/** 按文件名与路径匹配 `@` 联想文件列表（确定性排序：未挂载优先、文件名匹配优先、路径码点序兜底）。 */
export function filterAttachFiles(
  files: SourceFile[],
  query: string,
  attachedPaths: string[] = [],
  limit = 8,
): SourceFile[] {
  const needle = query.trim().toLowerCase();
  const attached = new Set(attachedPaths);
  const scored: { file: SourceFile; rank: number }[] = [];

  for (const file of files) {
    const lowerPath = file.path.toLowerCase();
    const slash = lowerPath.lastIndexOf('/');
    const base = slash >= 0 ? lowerPath.slice(slash + 1) : lowerPath;
    if (needle) {
      if (base.startsWith(needle)) {
        scored.push({ file, rank: 0 });
      } else if (base.includes(needle)) {
        scored.push({ file, rank: 1 });
      } else if (lowerPath.includes(needle)) {
        scored.push({ file, rank: 2 });
      }
    } else {
      scored.push({ file, rank: 0 });
    }
  }

  scored.sort(
    (a, b) =>
      a.rank - b.rank ||
      Number(attached.has(a.file.path)) - Number(attached.has(b.file.path)) ||
      a.file.path.localeCompare(b.file.path),
  );
  return scored.slice(0, limit).map((item) => item.file);
}

export interface AgentSessionExportTurn {
  role: 'user' | 'assistant';
  who: string;
  sourceLabel?: string;
  text: string;
  steps?: AgentToolStep[];
}

/** 将当前智能体修复会话、工具调用轨迹与守界补丁导出为可审阅的工程审计 Markdown。 */
export function renderAgentSessionMarkdown(input: {
  projectLabel: string;
  providerLabel: string;
  targetPaths: string[];
  frozenPaths: string[];
  turns: AgentSessionExportTurn[];
  patches: ValidatedAgentPatch[];
}): string {
  const lines: string[] = [
    `# 码镜 VibeLens · 智能体修复审计记录`,
    '',
    `- 项目：\`${input.projectLabel}\``,
    `- 执行引擎：\`${input.providerLabel}\``,
    `- 允许修改靶点（${input.targetPaths.length}）：${input.targetPaths.map((p) => `\`${p}\``).join('、') || '无'}`,
    `- 绝对冻结白名单（${input.frozenPaths.length}）：${input.frozenPaths.slice(0, 12).map((p) => `\`${p}\``).join('、') || '无'}`,
    '',
    '## 执行对话与工具轨迹',
    '',
  ];

  for (const [idx, turn] of input.turns.entries()) {
    lines.push(
      `### ${idx + 1}. ${turn.role === 'user' ? '指令' : turn.who}${turn.sourceLabel ? `（${turn.sourceLabel}）` : ''}`,
      '',
    );
    if (turn.steps && turn.steps.length > 0) {
      lines.push('| 工具 | 参数摘要 | 状态 | 耗时 | 说明 |');
      lines.push('|---|---|---|---|---|');
      for (const step of turn.steps) {
        lines.push(`| \`${step.tool}\` | \`${step.argsSummary}\` | ${step.status} | ${step.durationMs}ms | ${step.detail} |`);
      }
      lines.push('');
    }
    lines.push(turn.text, '');
  }

  const combined = buildCombinedUnifiedPatch(input.patches);
  if (combined) {
    lines.push('## 已通过护栏校验的统一补丁（.patch）', '', '```diff', combined.trimEnd(), '```', '');
  }

  return lines.join('\n');
}
