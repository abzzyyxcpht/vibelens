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
  actionId?: 'compile-contract' | 'open-capsule' | 'open-model';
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
    description: '在设置中切换 DeepSeek / 豆包 / 千问 / Claude / OpenAI / Ollama',
    prompt: '',
    kind: 'action',
    actionId: 'open-model',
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
