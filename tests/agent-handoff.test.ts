import { describe, expect, it } from 'vitest';
import {
  buildAgentHandoffPlan,
  buildGuardrailStressProbe,
} from '../src/core/agent/handoff';
import { applyValidatedPatches } from '../src/core/agent/patchEngine';
import { filterSlashCommands } from '../src/core/agent/workbench';
import { aggregateBlastRadius } from '../src/core/graph/blastRadius';
import { analyzeSample } from './helpers';

describe('多智能体工作负载分流与护栏压测探针', () => {
  it('在 xss-coupling-lab 样本上按真实分析指标计算四类角色工作负载', () => {
    const analysis = analyzeSample('xss-coupling-lab');
    const blockers = analysis.audit.findings.filter((item) => item.severity === 'blocker');
    const scope = aggregateBlastRadius(blockers, analysis.graph, analysis.files);

    const input = {
      findings: analysis.audit.findings,
      graph: analysis.graph,
      dependenciesCount: analysis.dependencies.length,
      frozenCount: scope.frozen.length,
    };
    const plan = buildAgentHandoffPlan(input);
    const repeat = buildAgentHandoffPlan(input);
    expect(repeat).toEqual(plan);

    const expectedSecurity = analysis.audit.findings.filter(
      (f) =>
        (f.category === 'secret' || f.category === 'permission' || f.category === 'xss' || f.category === 'logic') &&
        (f.severity === 'blocker' || f.severity === 'warning'),
    ).length;
    const expectedFullstack = analysis.audit.findings.filter(
      (f) => f.category === 'deploy' || f.category === 'dependency' || f.category === 'hollow',
    ).length;

    expect(plan.surgeon).toEqual({
      id: 'surgeon',
      count: expectedSecurity,
      hint: '待清除安全风险',
    });
    expect(plan.surgeon.count).toBeGreaterThan(0);

    expect(plan.architect).toEqual({
      id: 'architect',
      count: analysis.graph.cycleComponentCount,
      hint: '组循环依赖',
    });
    expect(plan.architect.count).toBeGreaterThan(0);

    expect(plan.fullstack).toEqual({
      id: 'fullstack',
      count: expectedFullstack,
      hint: '项工程与依赖风险',
    });

    expect(plan.verifier).toEqual({
      id: 'verifier',
      count: scope.frozen.length,
      hint: '个只读冻结护栏',
    });
    expect(plan.verifier.count).toBeGreaterThan(0);
  });

  it('在 ai-research-backend 样本上准确归类多栈安全与工程风险', () => {
    const analysis = analyzeSample('ai-research-backend');
    const blockers = analysis.audit.findings.filter((item) => item.severity === 'blocker');
    const scope = aggregateBlastRadius(blockers, analysis.graph, analysis.files);

    const plan = buildAgentHandoffPlan({
      findings: analysis.audit.findings,
      graph: analysis.graph,
      dependenciesCount: analysis.dependencies.length,
      frozenCount: scope.frozen.length,
    });

    expect(plan.surgeon.id).toBe('surgeon');
    expect(plan.surgeon.hint).toBe('待清除安全风险');
    expect(plan.surgeon.count).toBeGreaterThan(0);

    expect(plan.architect).toEqual({
      id: 'architect',
      count: analysis.graph.cycleComponentCount,
      hint: '组循环依赖',
    });

    expect(plan.fullstack.id).toBe('fullstack');
    expect(plan.fullstack.hint).toBe('项工程与依赖风险');
    expect(plan.fullstack.count).toBeGreaterThan(0);

    expect(plan.verifier).toEqual({
      id: 'verifier',
      count: scope.frozen.length,
      hint: '个只读冻结护栏',
    });
  });

  it('护栏压测探针稳定触发 blocked-frozen 与 blocked-unsafe 拦截且零修改源码', () => {
    const analysis = analyzeSample('xss-coupling-lab');
    const blockers = analysis.audit.findings.filter((item) => item.severity === 'blocker');
    const scope = aggregateBlastRadius(blockers, analysis.graph, analysis.files);

    const targetPaths = scope.targets.map((item) => item.path);
    const frozenPaths = scope.frozen.map((item) => item.path);
    expect(targetPaths.length).toBeGreaterThan(0);
    expect(frozenPaths.length).toBeGreaterThan(0);

    const snapshotBefore = analysis.files.map((file) => ({
      path: file.path,
      content: file.content,
      bytes: file.bytes,
    }));

    const probes = buildGuardrailStressProbe({
      files: analysis.files,
      allowedTargets: new Set(targetPaths),
      frozenPaths: new Set(frozenPaths),
    });

    // 验证不同 Set 插入顺序下输出完全确定
    const reversedProbes = buildGuardrailStressProbe({
      files: analysis.files,
      allowedTargets: new Set([...targetPaths].reverse()),
      frozenPaths: new Set([...frozenPaths].reverse()),
    });
    expect(reversedProbes).toEqual(probes);

    expect(probes).toHaveLength(2);
    expect(probes[0].status).toBe('blocked-frozen');
    expect(probes[0].title).toBe('压测 1 · 模拟越界修改冻结文件');
    expect(probes[0].line).toBe(1);
    expect(probes[0].file).toBe([...frozenPaths].sort()[0]);
    expect(probes[0].diffRows.length).toBeGreaterThan(0);

    expect(probes[1].status).toBe('blocked-unsafe');
    expect(probes[1].title).toBe('压测 2 · 模拟补丁反向注入高危 eval');
    expect(probes[1].line).toBe(1);
    expect(probes[1].file).toBe([...targetPaths].sort()[0]);
    expect(probes[1].replacement).toBe('eval("vibelens_guardrail_probe")');

    // 所有探针均不可被应用
    const applyAttempt = applyValidatedPatches(analysis.files, probes);
    expect(applyAttempt.appliedCount).toBe(0);
    expect(applyAttempt.touchedPaths).toEqual([]);

    // 确认输入 files 零修改
    const snapshotAfter = analysis.files.map((file) => ({
      path: file.path,
      content: file.content,
      bytes: file.bytes,
    }));
    expect(snapshotAfter).toEqual(snapshotBefore);

    // 边界回退：无冻结与靶点集合时仍对首个排序文件生成高危注入压测探针
    const fallbackProbes = buildGuardrailStressProbe({
      files: analysis.files,
      allowedTargets: new Set(),
      frozenPaths: new Set(),
    });
    expect(fallbackProbes).toHaveLength(1);
    expect(fallbackProbes[0].status).toBe('blocked-unsafe');
    expect(fallbackProbes[0].file).toBe([...analysis.files.map((f) => f.path)].sort()[0]);
  });

  it('斜杠命令 /probe 映射到护栏压测动作 run-guard-probe', () => {
    const matched = filterSlashCommands('/probe');
    expect(matched).toHaveLength(1);
    expect(matched[0]).toMatchObject({
      command: '/probe',
      kind: 'action',
      actionId: 'run-guard-probe',
      label: '护栏防火墙压测',
    });
  });
});
