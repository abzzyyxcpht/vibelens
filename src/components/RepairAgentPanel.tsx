import { useMemo, useRef, useState } from 'react';
import {
  buildRepairAgentPrompt,
  extractPatchesFromReply,
  runDeterministicRepairAgent,
  validateAgentPatch,
  type PatchGuardStatus,
  type ValidatedAgentPatch,
} from '../core/agent/patchEngine';
import { getRepairAgent, REPAIR_AGENTS, type RepairAgentId } from '../core/agent/personas';
import { isProviderReady, providerSummaryLabel } from '../core/agent/providers';
import { aggregateBlastRadius } from '../core/graph/blastRadius';
import { buildSourceZip, downloadBlob } from '../core/ingest/download';
import { sendAgentChat, type AgentChatMessage } from '../core/providers/agentClient';
import { safeFileName } from '../lib/export';
import { useAppStore } from '../state/store';
import type { AgentPatchApplySummary } from '../state/storeTypes';
import { notify } from '../state/toast';
import { Icon } from './icons';

interface ConversationTurn {
  id: string;
  role: 'user' | 'assistant';
  agentId: RepairAgentId;
  text: string;
  reasoning?: string;
  sourceLabel?: string;
  latencyMs?: number;
  patches?: ValidatedAgentPatch[];
  appliedSummary?: AgentPatchApplySummary | null;
}

const GUARD_LABEL: Record<PatchGuardStatus, string> = {
  safe: '守界通过',
  'blocked-frozen': '护栏拦截 · 冻结文件',
  'blocked-scope': '护栏拦截 · 超出靶点',
  'blocked-unsafe': '二次审计拦截',
  mismatch: '源码行未匹配',
};

/** 修复工作台内置多角色智能体对话 + 护栏防火墙 + 可视化 Diff 应用与实时复扫闭环。 */
export function RepairAgentPanel() {
  const source = useAppStore((state) => state.source);
  const files = useAppStore((state) => state.files);
  const graph = useAppStore((state) => state.graph);
  const findings = useAppStore((state) => state.findings);
  const checkedIds = useAppStore((state) => state.checkedIds);
  const session = useAppStore((state) => state.repairSession);
  const stale = useAppStore((state) => state.contractStale);
  const sandboxPatch = useAppStore((state) => state.sandboxPatch);
  const modelConfig = useAppStore((state) => state.modelConfig);
  const openSettings = useAppStore((state) => state.openSettings);
  const openSource = useAppStore((state) => state.openSource);
  const setView = useAppStore((state) => state.setView);
  const applyAgentPatches = useAppStore((state) => state.applyAgentPatches);
  const revertSandboxPatch = useAppStore((state) => state.revertSandboxPatch);

  const [agentId, setAgentId] = useState<RepairAgentId>('surgeon');
  const [input, setInput] = useState('');
  const [turns, setTurns] = useState<ConversationTurn[]>([]);
  const [selectedPatchIds, setSelectedPatchIds] = useState<Record<string, boolean>>({});
  const [sending, setSending] = useState(false);
  const [applyingTurnId, setApplyingTurnId] = useState<string | null>(null);
  const turnSeq = useRef(0);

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

  const scope = useMemo(() => {
    if (session && !stale && session.scope) {
      return {
        targets: new Set(session.scope.targets.map((item) => item.path)),
        frozen: new Set(session.scope.frozen.map((item) => item.path)),
      };
    }
    const agg = aggregateBlastRadius(selectedFindings, graph, files);
    return {
      targets: new Set(agg.targets.map((item) => item.path)),
      frozen: new Set(agg.frozen.map((item) => item.path)),
    };
  }, [session, stale, selectedFindings, graph, files]);

  const totalProposedSafe = useMemo(
    () =>
      turns.reduce(
        (sum, turn) => sum + (turn.patches?.filter((p) => p.status === 'safe').length ?? 0),
        0,
      ),
    [turns],
  );
  const totalBlocked = useMemo(
    () =>
      turns.reduce(
        (sum, turn) => sum + (turn.patches?.filter((p) => p.status !== 'safe').length ?? 0),
        0,
      ),
    [turns],
  );

  const pipelineStep = sandboxPatch
    ? 4
    : totalProposedSafe > 0
      ? 3
      : turns.length > 0
        ? 2
        : selectedFindings.length > 0
          ? 1
          : 0;

  const togglePatch = (patchId: string) => {
    setSelectedPatchIds((prev) => ({ ...prev, [patchId]: !prev[patchId] }));
  };

  const sendMessage = async (promptText: string, forceDeterministic = false) => {
    const clean = promptText.trim();
    if (!clean || sending) return;
    setInput('');
    const userTurnId = `turn-${++turnSeq.current}`;
    const userTurn: ConversationTurn = {
      id: userTurnId,
      role: 'user',
      agentId,
      text: clean,
    };
    const nextTurns = [...turns, userTurn];
    setTurns(nextTurns);
    setSending(true);

    try {
      let replyText = '';
      let reasoning: string | undefined;
      let sourceLabel = '确定性修复引擎';
      let latencyMs: number | undefined;
      let validatedPatches: ValidatedAgentPatch[] = [];

      if (externalReady && !forceDeterministic) {
        const { system, contextBlock } = buildRepairAgentPrompt({
          agentId,
          projectLabel: source?.label ?? '当前项目',
          userPrompt: clean,
          selectedFindings,
          files,
          graph,
          allowedTargets: [...scope.targets],
          frozenPaths: [...scope.frozen],
        });
        const history: AgentChatMessage[] = nextTurns.slice(-6).map((item) => ({
          role: item.role,
          content: item.text,
        }));
        const chatMessages: AgentChatMessage[] = [
          { role: 'system', content: `${system}\n\n${contextBlock}` },
          ...history,
        ];

        try {
          const response = await sendAgentChat(modelConfig, chatMessages);
          const extracted = extractPatchesFromReply(response.content);
          replyText = extracted.cleanText;
          reasoning = response.reasoning;
          sourceLabel = `${response.model}（${response.transport === 'proxy' ? '中继' : '直连'}）`;
          latencyMs = response.latencyMs;
          validatedPatches = extracted.patches.map((raw, idx) =>
            validateAgentPatch(
              raw,
              { files, allowedTargets: scope.targets, frozenPaths: scope.frozen },
              turnSeq.current * 100 + idx,
            ),
          );
        } catch (caught) {
          const reason = caught instanceof Error ? caught.message : '模型请求失败';
          notify(`${reason}，已自动回退至内置确定性修复引擎`, { tone: 'warn', key: 'agent-fallback' });
          const fallback = runDeterministicRepairAgent({
            agentId,
            userPrompt: clean,
            selectedFindings,
            allFindings: findings,
            files,
            graph,
            allowedTargets: scope.targets,
            frozenPaths: scope.frozen,
          });
          replyText = `${fallback.text}\n\n（说明：外部模型暂未连通 — ${reason}）`;
          validatedPatches = fallback.patches;
        }
      } else {
        const deterministic = runDeterministicRepairAgent({
          agentId,
          userPrompt: clean,
          selectedFindings,
          allFindings: findings,
          files,
          graph,
          allowedTargets: scope.targets,
          frozenPaths: scope.frozen,
        });
        replyText = deterministic.text;
        validatedPatches = deterministic.patches;
      }

      const assistantTurn: ConversationTurn = {
        id: `turn-${++turnSeq.current}`,
        role: 'assistant',
        agentId,
        text: replyText,
        reasoning,
        sourceLabel,
        latencyMs,
        patches: validatedPatches,
      };
      setTurns((prev) => [...prev, assistantTurn]);
      if (validatedPatches.length > 0) {
        setSelectedPatchIds((prev) => {
          const updated = { ...prev };
          for (const patch of validatedPatches) {
            if (patch.status === 'safe') updated[patch.id] = true;
          }
          return updated;
        });
      }
    } finally {
      setSending(false);
    }
  };

  const applyTurnPatches = async (turn: ConversationTurn) => {
    if (!turn.patches || applyingTurnId) return;
    const picked = turn.patches.filter((p) => p.status === 'safe' && selectedPatchIds[p.id]);
    if (picked.length === 0) {
      notify('请先勾选至少一条守界通过的补丁', { tone: 'warn', key: 'agent-patch' });
      return;
    }
    setApplyingTurnId(turn.id);
    try {
      const summary = await applyAgentPatches(picked);
      if (summary) {
        setTurns((prev) =>
          prev.map((item) => (item.id === turn.id ? { ...item, appliedSummary: summary } : item)),
        );
      }
    } finally {
      setApplyingTurnId(null);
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
    <section className="agent-workbench" aria-label="智能体可视化修复工作台">
      <ol className="repair-pipeline" aria-label="可视化修复流水线">
        {[
          { step: '01', label: '圈定靶点', meta: `${selectedFindings.length} 风险 · ${scope.targets.size} 文件` },
          { step: '02', label: '智能体方案', meta: persona.name },
          {
            step: '03',
            label: '护栏与 Diff',
            meta: totalProposedSafe > 0 ? `${totalProposedSafe} 守界 / ${totalBlocked} 拦截` : '待生成补丁',
          },
          {
            step: '04',
            label: '应用与复扫',
            meta: sandboxPatch ? `已应用 ${sandboxPatch.applied.length} 处` : '待执行',
          },
        ].map((node, index) => {
          const state =
            pipelineStep > index + 1 ? 'done' : pipelineStep === index + 1 ? 'active' : 'idle';
          return (
            <li key={node.step} className={`pipeline-node ${state}`}>
              <span className="pipeline-idx mono">{node.step}</span>
              <div>
                <strong>{node.label}</strong>
                <span className="mono">{node.meta}</span>
              </div>
            </li>
          );
        })}
      </ol>

      <div className="agent-bar">
        <div className="agent-personas" role="radiogroup" aria-label="选择修复智能体角色">
          {REPAIR_AGENTS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={agentId === item.id}
              className={`agent-persona${agentId === item.id ? ' active' : ''}`}
              onClick={() => setAgentId(item.id)}
            >
              <span className="agent-persona-top">
                <strong>{item.name}</strong>
                <em>{item.tag}</em>
              </span>
              <small>{item.role}</small>
            </button>
          ))}
        </div>

        <div className="agent-provider-bar">
          <div className="agent-provider-info">
            <span className={`agent-provider-dot${externalReady ? ' on' : ''}`} aria-hidden="true" />
            <span className="mono">{providerLabel}</span>
          </div>
          <button
            type="button"
            className="btn tiny"
            onClick={() => openSettings('model')}
          >
            配置模型供应商
          </button>
        </div>
      </div>

      {sandboxPatch && (
        <div className="agent-sandbox-strip" role="status">
          <span>
            可视化修复已生效：修改 <b className="mono">{sandboxPatch.applied.length}</b> 处（
            <b className="mono">{sandboxPatch.touchedPaths.length}</b> 个靶点），冻结文件零改动。
          </span>
          <div className="agent-sandbox-actions">
            {sandboxPatch.touchedPaths[0] && (
              <button
                type="button"
                className="btn tiny"
                onClick={() => openSource(sandboxPatch.touchedPaths[0])}
              >
                源码红绿对照
              </button>
            )}
            <button type="button" className="btn tiny" onClick={downloadPatchedZip}>
              <Icon name="download" size={13} />
              导出修补源码 ZIP
            </button>
            <button
              type="button"
              className="btn tiny quiet"
              onClick={() => void revertSandboxPatch()}
            >
              撤销修补
            </button>
          </div>
        </div>
      )}

      <div className="agent-stream" role="log" aria-live="polite" aria-label="智能体对话与补丁记录">
        {turns.length === 0 ? (
          <div className="agent-welcome">
            <div className="agent-welcome-head">
              <strong>{persona.name}已就绪</strong>
              <span>{persona.summary}</span>
            </div>
            <p className="agent-welcome-scope">
              当前工作边界：目标风险 <b className="mono">{selectedFindings.length}</b> 条 · 允许修改{' '}
              <b className="mono">{scope.targets.size}</b> 个文件 · 冻结保护{' '}
              <b className="mono">{scope.frozen.size}</b> 个文件。所有补丁在应用前均经护栏防火墙校验。
            </p>
            <div className="agent-welcome-actions">
              <button
                type="button"
                className="btn primary"
                disabled={sending || files.length === 0}
                onClick={() => void sendMessage(persona.quickPrompts[0])}
              >
                <Icon name="zap" size={14} />
                生成可视化修复方案
              </button>
              {findings.length === 0 && (
                <button type="button" className="btn" onClick={() => setView('architecture')}>
                  查看架构与矩阵
                </button>
              )}
            </div>
            <div className="agent-quick-list" aria-label="快捷指令">
              {persona.quickPrompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="agent-quick-chip"
                  disabled={sending}
                  onClick={() => void sendMessage(prompt)}
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          turns.map((turn) => {
            const turnAgent = getRepairAgent(turn.agentId);
            const patches = turn.patches ?? [];
            const safePatches = patches.filter((p) => p.status === 'safe');
            const checkedCount = safePatches.filter((p) => selectedPatchIds[p.id]).length;

            return (
              <article key={turn.id} className={`agent-turn ${turn.role}`}>
                <header className="agent-turn-head">
                  <strong>{turn.role === 'user' ? '你的指令' : turnAgent.name}</strong>
                  {turn.sourceLabel && (
                    <span className="agent-turn-meta mono">
                      {turn.sourceLabel}
                      {turn.latencyMs ? ` · ${turn.latencyMs}ms` : ''}
                    </span>
                  )}
                </header>

                {turn.reasoning && (
                  <details className="agent-reasoning">
                    <summary>查看模型推理过程</summary>
                    <pre>{turn.reasoning}</pre>
                  </details>
                )}

                <div className="agent-turn-text">
                  {turn.text.split(/\n{2,}/).map((para, idx) => (
                    <p key={idx}>{para}</p>
                  ))}
                </div>

                {patches.length > 0 && (
                  <div className="agent-patches">
                    <div className="agent-patches-head">
                      <span>
                        可视化补丁队列（<b className="mono">{safePatches.length}</b> 份守界通过
                        {patches.length - safePatches.length > 0
                          ? ` · ${patches.length - safePatches.length} 份已拦截`
                          : ''}
                        ）
                      </span>
                      {safePatches.length > 0 && (
                        <button
                          type="button"
                          className="btn primary tiny"
                          disabled={checkedCount === 0 || applyingTurnId !== null}
                          onClick={() => void applyTurnPatches(turn)}
                        >
                          {applyingTurnId === turn.id
                            ? '正在应用并复扫…'
                            : `应用选中补丁并复扫（${checkedCount}）`}
                        </button>
                      )}
                    </div>

                    {patches.map((patch) => {
                      const canApply = patch.status === 'safe';
                      return (
                        <div
                          key={patch.id}
                          className={`agent-patch-card state-${patch.status}`}
                        >
                          <div className="agent-patch-top">
                            <label className="agent-patch-check">
                              <input
                                type="checkbox"
                                disabled={!canApply}
                                checked={canApply && Boolean(selectedPatchIds[patch.id])}
                                onChange={() => togglePatch(patch.id)}
                              />
                              <span className="mono">{patch.ruleId}</span>
                              <strong>{patch.title}</strong>
                            </label>
                            <div className="agent-patch-tail">
                              <span className={`guard-stamp state-${patch.status}`}>
                                {GUARD_LABEL[patch.status]}
                              </span>
                              <button
                                type="button"
                                className="text-btn mono"
                                onClick={() => openSource(patch.file, patch.line)}
                              >
                                {patch.file}:{patch.line}
                              </button>
                            </div>
                          </div>
                          <p className="agent-patch-note">{patch.status === 'safe' ? patch.rationale : patch.guardNote}</p>
                          <div className="agent-diff-box mono" aria-label={`${patch.file} 可视化差异`}>
                            {patch.diffRows.map((row, idx) => (
                              <div key={idx} className={`agent-diff-line ${row.kind}`}>
                                <span className="agent-diff-no">{row.lineNumber}</span>
                                <span className="agent-diff-sign">
                                  {row.kind === 'del' ? '−' : row.kind === 'add' ? '+' : ' '}
                                </span>
                                <span className="agent-diff-code">{row.text || ' '}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}

                    {turn.appliedSummary && (
                      <div className="agent-apply-summary" role="status">
                        <strong>复扫验证完成</strong>
                        <span className="mono">
                          已应用 {turn.appliedSummary.appliedCount} 处补丁 · 阻断{' '}
                          {turn.appliedSummary.beforeBlockers} → {turn.appliedSummary.afterBlockers}
                          {turn.appliedSummary.beforeScore !== null && turn.appliedSummary.afterScore !== null
                            ? ` · 就绪分 ${turn.appliedSummary.beforeScore} → ${turn.appliedSummary.afterScore}`
                            : ''}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>

      <form
        className="agent-composer"
        onSubmit={(event) => {
          event.preventDefault();
          void sendMessage(input);
        }}
      >
        <textarea
          value={input}
          rows={2}
          aria-label="向修复智能体发送指令"
          placeholder={`向「${persona.name}」提问或要求生成补丁（Ctrl / ⌘ + Enter 发送）`}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
              event.preventDefault();
              void sendMessage(input);
            }
          }}
        />
        <div className="agent-composer-foot">
          <div className="agent-composer-chips">
            <button
              type="button"
              className="btn tiny quiet"
              disabled={sending || files.length === 0}
              onClick={() => void sendMessage(persona.quickPrompts[0], true)}
              title="使用内置确定性引擎即时生成当前靶点的可视化最小补丁"
            >
              快速生成可视化补丁
            </button>
            {turns.length > 0 && (
              <button
                type="button"
                className="btn tiny quiet"
                disabled={sending}
                onClick={() => {
                  setTurns([]);
                  setSelectedPatchIds({});
                }}
              >
                清空对话
              </button>
            )}
          </div>
          <button
            type="submit"
            className="btn primary"
            disabled={sending || !input.trim()}
          >
            {sending ? '智能体分析中…' : '发送指令'}
          </button>
        </div>
      </form>
    </section>
  );
}
