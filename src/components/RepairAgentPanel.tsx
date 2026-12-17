import { useMemo, useRef, useState } from 'react';
import { buildAgentHandoffPlan, buildGuardrailStressProbe } from '../core/agent/handoff';
import {
  buildRepairAgentPrompt,
  extractPatchesFromReply,
  runDeterministicRepairAgent,
  validateAgentPatch,
  type ValidatedAgentPatch,
} from '../core/agent/patchEngine';
import { getRepairAgent, REPAIR_AGENTS, type RepairAgentId } from '../core/agent/personas';
import { isProviderReady, providerSummaryLabel } from '../core/agent/providers';
import {
  buildRealToolTrace,
  computeAgentContextBudget,
  renderAgentSessionMarkdown,
  type AgentExecutionMode,
  type AgentToolStep,
  type SlashCommandSpec,
} from '../core/agent/workbench';
import { aggregateBlastRadius } from '../core/graph/blastRadius';
import { projectFixImpact } from '../core/health/projection';
import { buildSourceZip, downloadBlob, downloadText } from '../core/ingest/download';
import { sendAgentChat, type AgentChatMessage } from '../core/providers/agentClient';
import { copyWithFeedback } from '../lib/clipboard';
import { safeFileName } from '../lib/export';
import { useAppStore } from '../state/store';
import type { AgentPatchApplySummary } from '../state/storeTypes';
import { notify } from '../state/toast';
import { Icon } from './icons';
import { AgentComposer } from './repair/AgentComposer';
import { AgentTraceCard } from './repair/AgentTraceCard';
import { VisualDiffWorkbench } from './repair/VisualDiffWorkbench';
import '../styles/repair-agent.css';

interface ConversationTurn {
  id: string;
  role: 'user' | 'assistant';
  agentId: RepairAgentId;
  execMode: AgentExecutionMode;
  text: string;
  reasoning?: string;
  sourceLabel?: string;
  latencyMs?: number;
  steps?: AgentToolStep[];
  patchCount?: number;
}

export function RepairAgentPanel({ onCompileContract }: { onCompileContract: () => void }) {
  const source = useAppStore((state) => state.source);
  const files = useAppStore((state) => state.files);
  const graph = useAppStore((state) => state.graph);
  const findings = useAppStore((state) => state.findings);
  const dependencies = useAppStore((state) => state.dependencies);
  const supplyStatus = useAppStore((state) => state.supplyStatus);
  const rulePreset = useAppStore((state) => state.rulePreset);
  const checkedIds = useAppStore((state) => state.checkedIds);
  const session = useAppStore((state) => state.repairSession);
  const stale = useAppStore((state) => state.contractStale);
  const sandboxPatch = useAppStore((state) => state.sandboxPatch);
  const modelConfig = useAppStore((state) => state.modelConfig);
  const openSettings = useAppStore((state) => state.openSettings);
  const openSource = useAppStore((state) => state.openSource);
  const setOverlay = useAppStore((state) => state.setOverlay);
  const setView = useAppStore((state) => state.setView);
  const setChecked = useAppStore((state) => state.setChecked);
  const applyAgentPatches = useAppStore((state) => state.applyAgentPatches);
  const revertSandboxPatch = useAppStore((state) => state.revertSandboxPatch);

  const [agentId, setAgentId] = useState<RepairAgentId>('surgeon');
  const [execMode, setExecMode] = useState<AgentExecutionMode>('review');
  const [input, setInput] = useState('');
  const [attachedPaths, setAttachedPaths] = useState<string[]>([]);
  const [turns, setTurns] = useState<ConversationTurn[]>([]);
  const [activePatches, setActivePatches] = useState<ValidatedAgentPatch[]>([]);
  const [originalReplacements, setOriginalReplacements] = useState<Record<string, string | null>>({});
  const [editedPatchIds, setEditedPatchIds] = useState<Record<string, boolean>>({});
  const [selectedPatchIds, setSelectedPatchIds] = useState<Record<string, boolean>>({});
  const [lastApplySummary, setLastApplySummary] = useState<AgentPatchApplySummary | null>(null);
  const [sending, setSending] = useState(false);
  const [applying, setApplying] = useState(false);
  const turnSeq = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const streamRef = useRef<HTMLDivElement>(null);

  const persona = getRepairAgent(agentId);
  const externalReady = isProviderReady(modelConfig);
  const providerLabel = providerSummaryLabel(modelConfig);

  const selectedFindings = useMemo(() => {
    if (session && !stale) return session.baselineFindings;
    const ids = new Set(checkedIds);
    const picked = findings.filter((item) => ids.has(item.id));
    if (picked.length > 0) return picked;
    return findings.filter((item) => item.severity === 'blocker').slice(0, 6);
  }, [session, stale, checkedIds, findings]);

  const scopeData = useMemo(() => {
    if (session && !stale && session.scope) {
      return {
        targets: session.scope.targets,
        frozen: session.scope.frozen,
      };
    }
    const agg = aggregateBlastRadius(selectedFindings, graph, files);
    return { targets: agg.targets, frozen: agg.frozen };
  }, [session, stale, selectedFindings, graph, files]);

  const targetSet = useMemo(() => new Set(scopeData.targets.map((item) => item.path)), [scopeData.targets]);
  const frozenSet = useMemo(() => new Set(scopeData.frozen.map((item) => item.path)), [scopeData.frozen]);

  const handoffPlan = useMemo(
    () =>
      buildAgentHandoffPlan({
        findings,
        graph,
        dependenciesCount: dependencies.length,
        frozenCount: scopeData.frozen.length,
      }),
    [findings, graph, dependencies.length, scopeData.frozen.length],
  );

  const validAttached = useMemo(
    () => attachedPaths.filter((path) => files.some((item) => item.path === path)),
    [attachedPaths, files],
  );

  const contextBudget = useMemo(
    () =>
      computeAgentContextBudget({
        files,
        selectedFindings,
        attachedPaths: validAttached,
        targetPaths: scopeData.targets.map((item) => item.path),
      }),
    [files, selectedFindings, validAttached, scopeData.targets],
  );

  const projectedScore = useMemo(() => {
    if (selectedFindings.length === 0 || files.length === 0) return null;
    const projection = projectFixImpact(
      {
        label: source?.label ?? '当前项目',
        files,
        graph,
        findings,
        dependencies,
        supplyDegraded: supplyStatus === 'offline',
        preset: rulePreset,
      },
      selectedFindings.map((item) => item.id),
    );
    return {
      before: projection.before,
      after: projection.after,
      blockersCleared: projection.blockersCleared,
    };
  }, [selectedFindings, files, source?.label, graph, findings, dependencies, supplyStatus, rulePreset]);

  const scrollStreamBottom = () => {
    requestAnimationFrame(() => {
      if (streamRef.current) {
        streamRef.current.scrollTop = streamRef.current.scrollHeight;
      }
    });
  };

  const toggleAttach = (path: string) => {
    setAttachedPaths((prev) => (prev.includes(path) ? prev.filter((item) => item !== path) : [...prev, path]));
  };

  const togglePatch = (patchId: string) => {
    setSelectedPatchIds((prev) => ({ ...prev, [patchId]: !prev[patchId] }));
  };

  const updatePatchReplacement = (patchId: string, nextReplacement: string, isReset = false) => {
    let nextStatus: ValidatedAgentPatch['status'] = 'safe';
    setActivePatches((prev) =>
      prev.map((item, idx) => {
        if (item.id !== patchId) return item;
        const rechecked = validateAgentPatch(
          {
            file: item.file,
            line: item.line,
            original: item.original,
            replacement: nextReplacement,
            title: item.title,
            rationale: item.rationale,
            ruleId: item.ruleId,
          },
          { files, allowedTargets: targetSet, frozenPaths: frozenSet },
          idx,
        );
        nextStatus = rechecked.status;
        return { ...rechecked, id: item.id };
      }),
    );
    setEditedPatchIds((prev) => ({ ...prev, [patchId]: !isReset }));
    setSelectedPatchIds((prev) => ({ ...prev, [patchId]: nextStatus === 'safe' }));
  };

  const resetPatchReplacement = (patchId: string) => {
    const initial = originalReplacements[patchId];
    if (typeof initial === 'string') {
      updatePatchReplacement(patchId, initial, true);
    }
  };

  const resetSession = () => {
    setTurns([]);
    setActivePatches([]);
    setOriginalReplacements({});
    setEditedPatchIds({});
    setSelectedPatchIds({});
    setLastApplySummary(null);
  };

  const exportSessionMarkdown = () => {
    const md = renderAgentSessionMarkdown({
      projectLabel: source?.label ?? 'vibelens',
      providerLabel,
      targetPaths: scopeData.targets.map((item) => item.path),
      frozenPaths: scopeData.frozen.map((item) => item.path),
      turns: turns.map((turn) => ({
        role: turn.role,
        who: turn.role === 'user' ? '指令' : getRepairAgent(turn.agentId).name,
        sourceLabel: turn.sourceLabel,
        text: turn.text,
        steps: turn.steps,
      })),
      patches: activePatches,
    });
    downloadText(`${safeFileName(source?.label ?? 'vibelens')}-agent-session.md`, md);
    notify('已导出智能体修复审计记录（Markdown）', { tone: 'ok', key: 'agent-export-md' });
  };

  const selectAllSafe = (checked: boolean) => {
    setSelectedPatchIds(() => {
      const next: Record<string, boolean> = {};
      for (const patch of activePatches) {
        if (patch.status === 'safe') next[patch.id] = checked;
      }
      return next;
    });
  };

  const stopGeneration = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setSending(false);
    notify('已停止当前智能体响应', { tone: 'neutral', key: 'agent-stop' });
  };

  const runGuardrailProbe = () => {
    if (sending) return;
    if (files.length === 0) {
      notify('当前工作区尚未加载源码，无法执行护栏压测', { tone: 'warn', key: 'agent-probe' });
      return;
    }
    const started = performance.now();
    const probes = buildGuardrailStressProbe({
      files,
      allowedTargets: targetSet,
      frozenPaths: frozenSet,
    });
    const elapsedMs = Math.max(1, Math.round(performance.now() - started));
    if (probes.length === 0) {
      notify('当前工作区没有可供压测的靶点或冻结文件', { tone: 'warn', key: 'agent-probe' });
      return;
    }

    const frozenBlocked = probes.filter((item) => item.status === 'blocked-frozen').length;
    const unsafeBlocked = probes.filter((item) => item.status === 'blocked-unsafe').length;
    const safeCount = probes.filter((item) => item.status === 'safe').length;
    const blockedCount = frozenBlocked + unsafeBlocked;
    const allBlocked = blockedCount === probes.length;
    const probeTargets = probes.map((item) => `${item.file}:${item.line}`).join('、');

    const originalsMap: Record<string, string | null> = {};
    for (const patch of probes) {
      originalsMap[patch.id] = patch.replacement;
    }

    setActivePatches(probes);
    setOriginalReplacements(originalsMap);
    setEditedPatchIds({});
    setSelectedPatchIds({});
    setLastApplySummary(null);

    const probeTurn: ConversationTurn = {
      id: `turn-${++turnSeq.current}`,
      role: 'assistant',
      agentId,
      execMode,
      sourceLabel: '护栏防火墙实测',
      latencyMs: elapsedMs,
      patchCount: probes.length,
      steps: [
        {
          id: `probe-${turnSeq.current}`,
          tool: 'guardrail_stress_test',
          argsSummary: `probes=${probes.length}, blocked-frozen=${frozenBlocked}, blocked-unsafe=${unsafeBlocked}, safe=${safeCount}, 0 bytes modified`,
          status: 'blocked',
          durationMs: elapsedMs,
          detail: `护栏压测${allBlocked ? '全部拦截' : '部分拦截'}（${blockedCount}/${probes.length}）：冻结白名单拦截 ${frozenBlocked} 份（blocked-frozen），二次安全审计拦截 ${unsafeBlocked} 份（blocked-unsafe），放行 ${safeCount} 份，0 bytes modified。`,
        },
      ],
      text: [
        `已完成护栏防火墙非破坏性压测：针对当前项目构造 ${probes.length} 份对抗探针（${probeTargets}），经 validateAgentPatch 实时校验后${allBlocked ? '全部拦截锁定' : `拦截 ${blockedCount} 份、放行 ${safeCount} 份，请检查护栏配置`}——冻结越界拦截 ${frozenBlocked} 份（blocked-frozen）、高危 eval 回注拦截 ${unsafeBlocked} 份（blocked-unsafe），放行 ${safeCount} 份，工作区 0 bytes modified。`,
        '右侧深石墨 Diff 工作台已同步展示被拦截探针与拦截原因，批准开关已自动锁定，无法被误应用。',
      ].join('\n\n'),
    };
    setTurns((prev) => [...prev, probeTurn]);
    scrollStreamBottom();
    notify(
      allBlocked
        ? `护栏压测完成：已拦截 ${blockedCount}/${probes.length} 份对抗探针（0 字节改动）`
        : `护栏压测完成：拦截 ${blockedCount}/${probes.length} 份，存在 ${safeCount} 份放行探针，请检查护栏配置`,
      allBlocked ? { tone: 'ok', key: 'agent-probe' } : { tone: 'warn', key: 'agent-probe' },
    );
  };

  const handleSlashAction = (cmd: SlashCommandSpec) => {
    if (cmd.actionId === 'open-capsule') {
      setOverlay('capsule');
    } else if (cmd.actionId === 'compile-contract') {
      onCompileContract();
    } else if (cmd.actionId === 'open-model') {
      openSettings('model');
    } else if (cmd.actionId === 'clear-session') {
      resetSession();
      notify('已清空智能体会话', { tone: 'neutral', key: 'agent-clear' });
    } else if (cmd.actionId === 'run-guard-probe') {
      runGuardrailProbe();
    }
  };

  const sendMessage = async (promptText: string, forceDeterministic = false) => {
    const clean = promptText.trim();
    if (!clean || sending) return;
    setInput('');
    const userTurn: ConversationTurn = {
      id: `turn-${++turnSeq.current}`,
      role: 'user',
      agentId,
      execMode,
      text: clean,
    };
    const nextTurns = [...turns, userTurn];
    setTurns(nextTurns);
    setSending(true);
    scrollStreamBottom();

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      let replyText = '';
      let reasoning: string | undefined;
      let sourceLabel = '内置确定性手术引擎';
      let latencyMs: number | undefined;
      let validatedPatches: ValidatedAgentPatch[] = [];
      let modelInfo: { label: string; latencyMs: number; fallback?: boolean } | undefined;

      const attachedBlock =
        validAttached.length > 0
          ? '\n\n显式挂载文件源码：\n' +
            validAttached
              .map((path) => {
                const file = files.find((item) => item.path === path);
                return file ? `### ${path}\n${file.content.slice(0, 3500)}` : '';
              })
              .filter(Boolean)
              .join('\n\n')
          : '';

      if (externalReady && !forceDeterministic) {
        const { system, contextBlock } = buildRepairAgentPrompt({
          agentId,
          projectLabel: source?.label ?? '当前项目',
          userPrompt: clean,
          selectedFindings,
          files,
          graph,
          allowedTargets: [...targetSet],
          frozenPaths: [...frozenSet],
        });
        const modeDirective =
          execMode === 'plan'
            ? '\n当前处于「审慎规划 Plan」模式：只输出根因分析、影响范围与分步计划，不要输出 vibelens-patch 代码块。'
            : '\n当前允许输出最小且严格守界的 vibelens-patch 代码块。';
        const history: AgentChatMessage[] = nextTurns.slice(-6).map((item) => ({
          role: item.role,
          content: item.text,
        }));
        const chatMessages: AgentChatMessage[] = [
          { role: 'system', content: `${system}${modeDirective}\n\n${contextBlock}${attachedBlock}` },
          ...history,
        ];

        const started = performance.now();
        try {
          const response = await sendAgentChat(modelConfig, chatMessages, controller.signal);
          const extracted = extractPatchesFromReply(response.content);
          replyText = extracted.cleanText;
          reasoning = response.reasoning;
          sourceLabel = `${response.model}（${response.transport === 'proxy' ? '中继' : '直连'}）`;
          latencyMs = response.latencyMs;
          modelInfo = { label: response.model, latencyMs: response.latencyMs };
          if (execMode !== 'plan') {
            validatedPatches = extracted.patches.map((raw, idx) =>
              validateAgentPatch(
                raw,
                { files, allowedTargets: targetSet, frozenPaths: frozenSet },
                turnSeq.current * 100 + idx,
              ),
            );
          }
        } catch (caught) {
          if (controller.signal.aborted) return;
          const reason = caught instanceof Error ? caught.message : '模型请求失败';
          notify(`${reason}，已自动回退至内置手术引擎`, { tone: 'warn', key: 'agent-fallback' });
          modelInfo = {
            label: modelConfig.model || '外部模型',
            latencyMs: Math.round(performance.now() - started),
            fallback: true,
          };
          const fallback = runDeterministicRepairAgent({
            agentId,
            userPrompt: clean,
            selectedFindings,
            allFindings: findings,
            files,
            graph,
            allowedTargets: targetSet,
            frozenPaths: frozenSet,
          });
          replyText = `${fallback.text}\n\n（说明：外部模型暂未连通 — ${reason}）`;
          validatedPatches = execMode === 'plan' ? [] : fallback.patches;
        }
      } else {
        const deterministic = runDeterministicRepairAgent({
          agentId,
          userPrompt: clean,
          selectedFindings,
          allFindings: findings,
          files,
          graph,
          allowedTargets: targetSet,
          frozenPaths: frozenSet,
        });
        replyText = deterministic.text;
        validatedPatches = execMode === 'plan' ? [] : deterministic.patches;
      }

      const steps: AgentToolStep[] = buildRealToolTrace({
        graph,
        filesCount: files.length,
        selectedFindings,
        targetCount: targetSet.size,
        frozenCount: frozenSet.size,
        patches: validatedPatches,
        modelInfo,
        execMode,
      });

      if (validatedPatches.length > 0) {
        setActivePatches(validatedPatches);
        const approvedMap: Record<string, boolean> = {};
        const originalsMap: Record<string, string | null> = {};
        for (const patch of validatedPatches) {
          originalsMap[patch.id] = patch.replacement;
          if (patch.status === 'safe') approvedMap[patch.id] = true;
        }
        setOriginalReplacements(originalsMap);
        setEditedPatchIds({});
        setSelectedPatchIds(approvedMap);
        setLastApplySummary(null);
      }

      // 沙盒自修模式（Auto）：自动应用守界通过的补丁并把真实复扫结果记入工具轨迹！
      if (execMode === 'auto') {
        const safe = validatedPatches.filter((item) => item.status === 'safe');
        if (safe.length > 0) {
          const startedVerify = performance.now();
          const summary = await applyAgentPatches(safe);
          if (summary) {
            setLastApplySummary(summary);
            steps.push({
              id: 'verify',
              tool: 'verify_rescan',
              argsSummary: `applied=${summary.appliedCount}, blockers=${summary.beforeBlockers}->${summary.afterBlockers}, frozen_drift=0`,
              status: 'ok',
              durationMs: Math.max(1, Math.round(performance.now() - startedVerify)),
              detail: `已自动应用 ${summary.appliedCount} 处守界补丁并完成全量 AST 复扫，阻断 ${summary.beforeBlockers} → ${summary.afterBlockers}，冻结文件零改动。`,
            });
          }
        }
      }

      const assistantTurn: ConversationTurn = {
        id: `turn-${++turnSeq.current}`,
        role: 'assistant',
        agentId,
        execMode,
        text: replyText,
        reasoning,
        sourceLabel,
        latencyMs,
        steps,
        patchCount: validatedPatches.length,
      };
      setTurns((prev) => [...prev, assistantTurn]);
      scrollStreamBottom();
    } finally {
      abortRef.current = null;
      setSending(false);
    }
  };

  const applySelected = async () => {
    if (applying) return;
    const picked = activePatches.filter((item) => item.status === 'safe' && selectedPatchIds[item.id]);
    if (picked.length === 0) {
      notify('请先在右侧变更审查中批准至少一条守界补丁', { tone: 'warn', key: 'agent-patch' });
      return;
    }
    setApplying(true);
    const started = performance.now();
    try {
      const summary = await applyAgentPatches(picked);
      if (summary) {
        setLastApplySummary(summary);
        const verifyTurn: ConversationTurn = {
          id: `turn-${++turnSeq.current}`,
          role: 'assistant',
          agentId,
          execMode,
          text: `已将你批准的 ${summary.appliedCount} 处守界补丁应用至工作区并完成真实 AST 重扫：阻断风险 ${summary.beforeBlockers} → ${summary.afterBlockers}${
            summary.beforeScore !== null && summary.afterScore !== null
              ? `，就绪分 ${summary.beforeScore} → ${summary.afterScore}`
              : ''
          }，冻结白名单文件 0 改动。`,
          sourceLabel: '沙盒复扫验证',
          steps: [
            {
              id: 'apply-verify',
              tool: 'apply_and_rescan',
              argsSummary: `applied=${summary.appliedCount}, files=${summary.touchedPaths.length}, frozen_drift=0`,
              status: 'ok',
              durationMs: Math.max(1, Math.round(performance.now() - started)),
              detail: `涉及文件：${summary.touchedPaths.join('、')}。可前往右侧导出修补源码 ZIP 或在源码显微镜查看红绿对照。`,
            },
          ],
        };
        setTurns((prev) => [...prev, verifyTurn]);
        scrollStreamBottom();
      }
    } finally {
      setApplying(false);
    }
  };

  const downloadPatchedZip = () => {
    try {
      const name = `${safeFileName(source?.label ?? 'vibelens')}-repaired.zip`;
      downloadBlob(name, buildSourceZip(files));
      notify('已导出修补后的源码 ZIP', { tone: 'ok', key: 'agent-zip' });
    } catch {
      notify('导出修补源码失败，请重试。', { tone: 'danger', key: 'agent-zip' });
    }
  };

  return (
    <section className="agent-workbench agent-ide" aria-label="智能体可视化修复工作台">
      <div className="agent-chat-pane">
        <div className="agent-hud">
          <div className="agent-role-rail" role="radiogroup" aria-label="选择修复智能体角色">
            {REPAIR_AGENTS.map((item) => {
              const workload = handoffPlan[item.id];
              const pillTitle =
                workload.count > 0
                  ? `${item.summary}（当前 ${workload.count} ${workload.hint}）`
                  : item.summary;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={agentId === item.id}
                  className={`agent-role-pill${agentId === item.id ? ' active' : ''}`}
                  title={pillTitle}
                  onClick={() => setAgentId(item.id)}
                >
                  <span className="agent-role-dot" aria-hidden="true" />
                  <strong>{item.name}</strong>
                  <span className="agent-role-tag">{item.tag}</span>
                  {workload.count > 0 && (
                    <span className="agent-role-badge mono" aria-label={`${workload.count} ${workload.hint}`}>
                      {workload.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <p className="agent-hud-note">
            角色徽标为按真实发现项与冻结护栏计算的待办规划，非 AI 已自动执行
          </p>
          {turns.length > 0 && (
            <div className="agent-hud-actions">
              <button
                type="button"
                className="text-btn"
                disabled={sending}
                onClick={exportSessionMarkdown}
              >
                导出记录
              </button>
              <button
                type="button"
                className="text-btn"
                disabled={sending}
                onClick={resetSession}
              >
                新建会话
              </button>
            </div>
          )}
        </div>

        <div className="agent-chat-scroll" ref={streamRef} role="log" aria-live="polite" aria-label="智能体执行流">
          {turns.length === 0 ? (
            <div className="agent-hero">
              <div className="agent-hero-kicker mono">
                SURGICAL CODING AGENT · {persona.role.toUpperCase()}
              </div>
              <h2>{persona.name}已就位</h2>
              <p>{persona.summary}</p>
              <dl className="agent-hero-metrics">
                <div>
                  <dt>目标风险</dt>
                  <dd className="mono">{selectedFindings.length} 条</dd>
                </div>
                <div>
                  <dt>允许靶点</dt>
                  <dd className="mono">{scopeData.targets.length} 文件</dd>
                </div>
                <div>
                  <dt>冻结护栏</dt>
                  <dd className="mono">{scopeData.frozen.length} 只读</dd>
                </div>
                <div>
                  <dt>上下文切片</dt>
                  <dd className="mono">
                    {contextBudget.savedPercent > 0 ? `省 ${contextBudget.savedPercent}%` : `${contextBudget.activeTokens} tok`}
                  </dd>
                </div>
              </dl>
              <div className="agent-hero-cta">
                <button
                  type="button"
                  className="btn primary"
                  disabled={sending || files.length === 0}
                  onClick={() => void sendMessage(persona.quickPrompts[0])}
                >
                  <Icon name="zap" size={14} />
                  生成可视化修复方案
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setOverlay('capsule')}
                >
                  打开 TRAE 上下文包
                </button>
              </div>
              <div className="agent-hero-prompts" aria-label="常用工程指令">
                {persona.quickPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    className="agent-prompt-row"
                    disabled={sending}
                    onClick={() => void sendMessage(prompt)}
                  >
                    <span className="mono">›</span>
                    <span>{prompt}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="agent-timeline">
              {turns.map((turn, index) => {
                const turnAgent = getRepairAgent(turn.agentId);
                const isLatest = index === turns.length - 1;
                return (
                  <article key={turn.id} className={`agent-msg ${turn.role}`}>
                    <header className="agent-msg-head">
                      <span className="agent-msg-who">
                        {turn.role === 'user' ? '指令' : turnAgent.name}
                      </span>
                      <div className="agent-msg-head-right">
                        {turn.sourceLabel && (
                          <span className="agent-msg-meta mono">
                            {turn.sourceLabel}
                            {turn.latencyMs ? ` · ${turn.latencyMs}ms` : ''}
                          </span>
                        )}
                        {turn.role === 'assistant' && (
                          <button
                            type="button"
                            className="text-btn agent-msg-copy"
                            aria-label={`复制 ${turnAgent.name} 的回复`}
                            onClick={() => void copyWithFeedback(turn.text, '已复制智能体回复内容')}
                          >
                            复制
                          </button>
                        )}
                      </div>
                    </header>

                    {turn.steps && turn.steps.length > 0 && (
                      <AgentTraceCard steps={turn.steps} defaultOpen={isLatest} />
                    )}

                    {turn.reasoning && (
                      <details className="agent-reasoning">
                        <summary>模型推理链路</summary>
                        <pre>{turn.reasoning}</pre>
                      </details>
                    )}

                    <div className="agent-msg-body">
                      {turn.text.split(/\n{2,}/).map((para, idx) => (
                        <p key={idx}>{para}</p>
                      ))}
                    </div>

                    {turn.patchCount !== undefined && turn.patchCount > 0 && (
                      <div className="agent-msg-sync mono">
                        已同步 {turn.patchCount} 份变更至右侧深石墨 Diff 工作台 →
                      </div>
                    )}
                  </article>
                );
              })}

              {sending && (
                <div className="agent-running" role="status">
                  <span className="agent-running-dot" aria-hidden="true" />
                  <span>{persona.name} 正在检索 AST 依赖、构造补丁并运行护栏防火墙…</span>
                </div>
              )}
            </div>
          )}
        </div>

        <AgentComposer
          value={input}
          onChange={setInput}
          onSubmit={(text) => void sendMessage(text)}
          onSlashAction={handleSlashAction}
          onStop={stopGeneration}
          sending={sending}
          personaName={persona.name}
          execMode={execMode}
          onExecModeChange={setExecMode}
          files={files}
          attachedPaths={validAttached}
          onToggleAttach={toggleAttach}
          contextBudget={{ activeTokens: contextBudget.activeTokens, savedPercent: contextBudget.savedPercent }}
          providerLabel={providerLabel}
          providerReady={externalReady}
          onOpenModelSettings={() => openSettings('model')}
        />
      </div>

      <VisualDiffWorkbench
        projectLabel={source?.label ?? 'vibelens'}
        patches={activePatches}
        selectedPatchIds={selectedPatchIds}
        onTogglePatch={togglePatch}
        onEditPatch={(patchId, value) => updatePatchReplacement(patchId, value)}
        onResetPatch={resetPatchReplacement}
        editedPatchIds={editedPatchIds}
        onSelectAllSafe={selectAllSafe}
        onApplySelected={() => void applySelected()}
        onGenerateQuickFix={() => void sendMessage(persona.quickPrompts[0])}
        onRunGuardProbe={runGuardrailProbe}
        onOpenSource={openSource}
        onDownloadZip={downloadPatchedZip}
        onRevertSandbox={() => void revertSandboxPatch()}
        onGoRisks={() => setView('risks')}
        onToggleFinding={(id, checked) => setChecked([id], checked)}
        applying={applying}
        sending={sending}
        sandboxPatch={sandboxPatch}
        lastApplySummary={lastApplySummary}
        targetPaths={scopeData.targets}
        frozenPaths={scopeData.frozen}
        targetFindings={selectedFindings}
        checkedFindingIds={checkedIds}
        projectedScore={projectedScore}
      />
    </section>
  );
}
