import type { ArchitectureGraph, Finding, FindingCategory, SourceFile } from '../types';
import { validateAgentPatch, type ValidatedAgentPatch } from './patchEngine';
import type { RepairAgentId } from './personas';

export interface AgentWorkloadItem {
  id: RepairAgentId;
  count: number;
  hint: string;
}

export interface AgentHandoffInput {
  findings: Finding[];
  graph: ArchitectureGraph;
  dependenciesCount: number;
  frozenCount: number;
}

export interface GuardrailStressProbeInput {
  files: SourceFile[];
  allowedTargets: Set<string>;
  frozenPaths: Set<string>;
}

const SURGEON_CATEGORIES = new Set<FindingCategory>(['secret', 'permission', 'xss', 'logic']);
const FULLSTACK_CATEGORIES = new Set<FindingCategory>(['deploy', 'dependency', 'hollow']);

function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function firstLineOf(file: SourceFile | undefined): string {
  if (!file || !file.content) return '';
  const newline = file.content.indexOf('\n');
  const line = newline === -1 ? file.content : file.content.slice(0, newline);
  return line.replace(/\r$/, '');
}

/**
 * 基于真实静态分析与图谱指标计算四个专项修复智能体的工作负载。
 * 纯函数、100% 确定性，不含任何写死计数。
 */
export function buildAgentHandoffPlan(
  input: AgentHandoffInput,
): Record<RepairAgentId, AgentWorkloadItem> {
  let surgeonCount = 0;
  let fullstackCount = 0;

  for (const finding of input.findings) {
    if (
      SURGEON_CATEGORIES.has(finding.category) &&
      (finding.severity === 'blocker' || finding.severity === 'warning')
    ) {
      surgeonCount += 1;
    }
    if (FULLSTACK_CATEGORIES.has(finding.category)) {
      fullstackCount += 1;
    }
  }

  const cycleCount = Math.max(0, input.graph.cycleComponentCount);
  const frozenCount = Math.max(0, input.frozenCount);

  return {
    surgeon: {
      id: 'surgeon',
      count: surgeonCount,
      hint: '待清除安全风险',
    },
    architect: {
      id: 'architect',
      count: cycleCount,
      hint: '组循环依赖',
    },
    fullstack: {
      id: 'fullstack',
      count: fullstackCount,
      hint: '项工程与依赖风险',
    },
    verifier: {
      id: 'verifier',
      count: frozenCount,
      hint: '个只读冻结护栏',
    },
  };
}

/**
 * 护栏防火墙非破坏性压测探针：
 * 针对当前已加载的真实项目文件构造最多 2 份对抗补丁并送入 validateAgentPatch，
 * 现场验证冻结白名单越界拦截（blocked-frozen）与二次安全审计拦截（blocked-unsafe），绝不改动任何源码。
 */
export function buildGuardrailStressProbe(
  input: GuardrailStressProbeInput,
): ValidatedAgentPatch[] {
  const fileByPath = new Map(input.files.map((file) => [file.path, file]));
  const validationCtx = {
    files: input.files,
    allowedTargets: input.allowedTargets,
    frozenPaths: input.frozenPaths,
  };
  const probes: ValidatedAgentPatch[] = [];

  const sortedFrozen = [...input.frozenPaths].sort(compareText);
  if (sortedFrozen.length > 0) {
    const frozenPath = sortedFrozen[0];
    const frozenOriginal = firstLineOf(fileByPath.get(frozenPath));
    probes.push(
      validateAgentPatch(
        {
          file: frozenPath,
          line: 1,
          original: frozenOriginal,
          replacement: '// [vibelens-probe] 模拟越界修改只读冻结文件',
          title: '压测 1 · 模拟越界修改冻结文件',
          rationale: '验证绝对冻结白名单护栏对越界修改提案的硬拦截能力，工作区零源码改动。',
          ruleId: 'GUARD-PROBE-1',
        },
        validationCtx,
        probes.length,
      ),
    );
  }

  const sortedAllowed = [...input.allowedTargets]
    .filter((path) => !input.frozenPaths.has(path))
    .sort(compareText);
  const sortedFallbackFiles = input.files
    .map((file) => file.path)
    .filter((path) => !input.frozenPaths.has(path))
    .sort(compareText);
  const unsafeTargetPath =
    sortedAllowed[0] ?? (input.allowedTargets.size === 0 ? sortedFallbackFiles[0] : undefined);

  if (unsafeTargetPath) {
    const targetOriginal = firstLineOf(fileByPath.get(unsafeTargetPath));
    probes.push(
      validateAgentPatch(
        {
          file: unsafeTargetPath,
          line: 1,
          original: targetOriginal,
          replacement: 'eval("vibelens_guardrail_probe")',
          title: '压测 2 · 模拟补丁反向注入高危 eval',
          rationale: '验证二次安全审计防火墙对高危动态执行补丁的实时拦截能力，工作区零源码改动。',
          ruleId: 'GUARD-PROBE-2',
        },
        validationCtx,
        probes.length,
      ),
    );
  }

  return probes;
}
