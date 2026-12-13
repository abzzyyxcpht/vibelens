import { useMemo, useState, type ReactNode } from 'react';
import type { PatchGuardStatus, ValidatedAgentPatch } from '../../core/agent/patchEngine';
import {
  buildCombinedUnifiedPatch,
  buildSplitDiffPairs,
  computeInlineDiffSegments,
  type InlineDiffSegment,
} from '../../core/agent/workbench';
import { downloadText } from '../../core/ingest/download';
import { SEVERITY_LABEL, type Finding } from '../../core/types';
import { basename } from '../../core/utils/path';
import { copyWithFeedback } from '../../lib/clipboard';
import { safeFileName } from '../../lib/export';
import type { AgentPatchApplySummary, SandboxPatchState } from '../../state/storeTypes';
import { notify } from '../../state/toast';
import { Icon } from '../icons';

function renderInlineSegments(segments: InlineDiffSegment[], highlightClass: string) {
  if (segments.length === 0) return ' ';
  return segments.map((seg, idx) =>
    seg.changed ? (
      <mark key={idx} className={highlightClass}>
        {seg.text}
      </mark>
    ) : (
      <span key={idx}>{seg.text}</span>
    ),
  );
}

const GUARD_LABEL: Record<PatchGuardStatus, string> = {
  safe: '守界通过',
  'blocked-frozen': '护栏拦截 · 冻结文件',
  'blocked-scope': '护栏拦截 · 超出靶点',
  'blocked-unsafe': '二次审计拦截',
  mismatch: '源码行未匹配',
};

export interface VisualDiffWorkbenchProps {
  projectLabel: string;
  patches: ValidatedAgentPatch[];
  selectedPatchIds: Record<string, boolean>;
  onTogglePatch: (patchId: string) => void;
  onEditPatch: (patchId: string, nextReplacement: string) => void;
  onResetPatch: (patchId: string) => void;
  editedPatchIds: Record<string, boolean>;
  onSelectAllSafe: (checked: boolean) => void;
  onApplySelected: () => void;
  onGenerateQuickFix: () => void;
  onRunGuardProbe?: () => void;
  onOpenSource: (path: string, line?: number) => void;
  onDownloadZip: () => void;
  onRevertSandbox: () => void;
  onGoRisks: () => void;
  onToggleFinding: (findingId: string, checked: boolean) => void;
  applying: boolean;
  sending: boolean;
  sandboxPatch: SandboxPatchState | null;
  lastApplySummary: AgentPatchApplySummary | null;
  targetPaths: { path: string; reason: string }[];
  frozenPaths: { path: string; reason: string }[];
  targetFindings: Finding[];
  checkedFindingIds: string[];
  projectedScore: { before: number; after: number; blockersCleared: number } | null;
}

/** 右栏可视化 Diff 与护栏工作台：支持深石墨统一/分屏 Diff 审查、单补丁批准、.patch 导出与边界透视。 */
export function VisualDiffWorkbench({
  projectLabel,
  patches,
  selectedPatchIds,
  onTogglePatch,
  onEditPatch,
  onResetPatch,
  editedPatchIds,
  onSelectAllSafe,
  onApplySelected,
  onGenerateQuickFix,
  onRunGuardProbe,
  onOpenSource,
  onDownloadZip,
  onRevertSandbox,
  onGoRisks,
  onToggleFinding,
  applying,
  sending,
  sandboxPatch,
  lastApplySummary,
  targetPaths,
  frozenPaths,
  targetFindings,
  checkedFindingIds,
  projectedScore,
}: VisualDiffWorkbenchProps) {
  const [rightTab, setRightTab] = useState<'diff' | 'guard' | 'targets'>('diff');
  const [diffLayout, setDiffLayout] = useState<'unified' | 'split'>('split');
  const [editingPatchId, setEditingPatchId] = useState<string | null>(null);

  const safePatches = useMemo(() => patches.filter((item) => item.status === 'safe'), [patches]);
  const blockedPatches = useMemo(() => patches.filter((item) => item.status !== 'safe'), [patches]);
  const approvedPatches = useMemo(
    () => safePatches.filter((item) => Boolean(selectedPatchIds[item.id])),
    [safePatches, selectedPatchIds],
  );
  const allSafeSelected = safePatches.length > 0 && approvedPatches.length === safePatches.length;
  const checkedFindingSet = useMemo(() => new Set(checkedFindingIds), [checkedFindingIds]);

  const exportCombinedPatch = () => {
    const content = buildCombinedUnifiedPatch(approvedPatches.length > 0 ? approvedPatches : safePatches);
    if (!content) {
      notify('当前没有可导出的守界补丁', { tone: 'warn', key: 'export-patch' });
      return;
    }
    downloadText(`${safeFileName(projectLabel)}-vibelens.patch`, content);
    notify(`已导出 ${approvedPatches.length || safePatches.length} 处变更的标准 .patch 文件`, {
      tone: 'ok',
      key: 'export-patch',
    });
  };

  return (
    <aside className="vdiff-pane" aria-label="可视化变更审查与护栏工作台">
      <div className="vdiff-tabs" role="tablist" aria-label="右侧审查面板">
        <button
          type="button"
          role="tab"
          aria-selected={rightTab === 'diff'}
          className={`vdiff-tab${rightTab === 'diff' ? ' active' : ''}`}
          onClick={() => setRightTab('diff')}
        >
          变更审查
          <span className="vdiff-tab-count mono">{patches.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={rightTab === 'guard'}
          className={`vdiff-tab${rightTab === 'guard' ? ' active' : ''}`}
          onClick={() => setRightTab('guard')}
        >
          护栏边界
          <span className="vdiff-tab-count mono">
            {targetPaths.length}/{frozenPaths.length}
          </span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={rightTab === 'targets'}
          className={`vdiff-tab${rightTab === 'targets' ? ' active' : ''}`}
          onClick={() => setRightTab('targets')}
        >
          修复目标
          <span className="vdiff-tab-count mono">{targetFindings.length}</span>
        </button>
      </div>

      {rightTab === 'diff' && (
        <div className="vdiff-body">
          <div className="vdiff-toolbar">
            <div className="vdiff-toolbar-left">
              <div className="vdiff-layout-seg" role="group" aria-label="Diff 展示视图">
                <button
                  type="button"
                  className={diffLayout === 'split' ? 'on' : ''}
                  aria-pressed={diffLayout === 'split'}
                  onClick={() => setDiffLayout('split')}
                >
                  双栏对照
                </button>
                <button
                  type="button"
                  className={diffLayout === 'unified' ? 'on' : ''}
                  aria-pressed={diffLayout === 'unified'}
                  onClick={() => setDiffLayout('unified')}
                >
                  统一视图
                </button>
              </div>
              {safePatches.length > 0 && (
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => onSelectAllSafe(!allSafeSelected)}
                >
                  {allSafeSelected ? '取消全选' : `全选守界（${safePatches.length}）`}
                </button>
              )}
            </div>
            <div className="vdiff-toolbar-right">
              {onRunGuardProbe && (
                <button
                  type="button"
                  className="btn tiny"
                  disabled={sending}
                  title="构造越界冻结文件与高危回注探针，现场验证护栏防火墙拦截（零源码改动）"
                  onClick={onRunGuardProbe}
                >
                  护栏压测
                </button>
              )}
              {safePatches.length > 0 && (
                <button type="button" className="btn tiny" onClick={exportCombinedPatch}>
                  <Icon name="download" size={13} />
                  导出 .patch
                </button>
              )}
              {safePatches.length > 0 && (
                <button
                  type="button"
                  className="btn primary tiny"
                  disabled={approvedPatches.length === 0 || applying}
                  onClick={onApplySelected}
                >
                  {applying ? '应用并复扫中…' : `应用已批准（${approvedPatches.length}）`}
                </button>
              )}
            </div>
          </div>

          {(lastApplySummary || projectedScore) && (
            <div className="vdiff-telemetry" role="status">
              {lastApplySummary ? (
                <>
                  <span className="vdiff-tel-badge ok">复扫已验证</span>
                  <span className="mono">
                    应用 {lastApplySummary.appliedCount} 处 · 阻断 {lastApplySummary.beforeBlockers} →{' '}
                    {lastApplySummary.afterBlockers}
                    {lastApplySummary.beforeScore !== null && lastApplySummary.afterScore !== null
                      ? ` · 就绪分 ${lastApplySummary.beforeScore} → ${lastApplySummary.afterScore}`
                      : ''}
                  </span>
                </>
              ) : (
                projectedScore && (
                  <>
                    <span className="vdiff-tel-badge info">预演</span>
                    <span className="mono">
                      批准所选风险后预计就绪分 {projectedScore.before} → {projectedScore.after}
                      {projectedScore.blockersCleared > 0
                        ? ` · 清除 ${projectedScore.blockersCleared} 项阻断`
                        : ''}
                    </span>
                  </>
                )
              )}
            </div>
          )}

          {sandboxPatch && (
            <div className="vdiff-sandbox-bar">
              <span>
                沙盒已生效：<b className="mono">{sandboxPatch.applied.length}</b> 处变更 · 冻结文件{' '}
                <b className="mono">0</b> 改动
              </span>
              <div className="vdiff-sandbox-btns">
                {sandboxPatch.touchedPaths[0] && (
                  <button
                    type="button"
                    className="btn tiny"
                    onClick={() => onOpenSource(sandboxPatch.touchedPaths[0])}
                  >
                    源码对照
                  </button>
                )}
                <button type="button" className="btn tiny" onClick={onDownloadZip}>
                  修补 ZIP
                </button>
                <button type="button" className="btn tiny quiet" onClick={onRevertSandbox}>
                  无损回滚
                </button>
              </div>
            </div>
          )}

          <div className="vdiff-scroll">
            {patches.length === 0 ? (
              <div className="vdiff-empty">
                <div className="vdiff-empty-mark mono" aria-hidden="true">
                  DIFF / GUARD
                </div>
                <strong>可视化变更审查区就绪</strong>
                <p>
                  在左侧发送指令或输入 <code>/fix</code> 后，智能体生成的每一处代码修改都会在此进入深石墨分屏 Diff
                  与护栏防火墙审查。
                </p>
                <div className="vdiff-empty-checks">
                  <span>① 冻结白名单越界拦截</span>
                  <span>② 补丁二次安全规则复核</span>
                  <span>③ 逐项批准与实时 AST 复扫</span>
                </div>
                <div className="vdiff-empty-actions">
                  <button
                    type="button"
                    className="btn primary"
                    disabled={sending}
                    onClick={onGenerateQuickFix}
                  >
                    <Icon name="zap" size={14} />
                    立即运行 /fix
                  </button>
                  {onRunGuardProbe && (
                    <button
                      type="button"
                      className="btn"
                      disabled={sending}
                      onClick={onRunGuardProbe}
                    >
                      护栏压测
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="vdiff-list">
                {blockedPatches.length > 0 && (
                  <div className="vdiff-firewall-alert" role="alert">
                    <strong>护栏防火墙已拦截 {blockedPatches.length} 份不合规补丁</strong>
                    <span>越界修改冻结文件或引入高危模式的提案已自动锁定，无法被误应用。</span>
                  </div>
                )}

                {patches.map((patch) => {
                  const canApply = patch.status === 'safe';
                  const approved = canApply && Boolean(selectedPatchIds[patch.id]);
                  const isEditing = editingPatchId === patch.id;
                  const wasEdited = Boolean(editedPatchIds[patch.id]);
                  const splitPairs = diffLayout === 'split' ? buildSplitDiffPairs(patch.diffRows) : [];
                  const canEditLine = patch.replacement !== null && patch.status !== 'blocked-frozen' && patch.status !== 'blocked-scope';

                  return (
                    <article
                      key={patch.id}
                      className={`agent-patch-card vdiff-card state-${patch.status}${approved ? ' approved' : ''}`}
                    >
                      <header className="vdiff-card-head">
                        <div className="vdiff-card-title">
                          <span className="vdiff-rule mono">{patch.ruleId}</span>
                          <strong>{patch.title}</strong>
                        </div>
                        <div className="vdiff-card-controls">
                          <span className={`guard-stamp state-${patch.status}`}>
                            {GUARD_LABEL[patch.status]}
                          </span>
                          {canEditLine && (
                            <button
                              type="button"
                              className={`vdiff-tool-btn${isEditing ? ' on' : ''}`}
                              aria-expanded={isEditing}
                              onClick={() => setEditingPatchId(isEditing ? null : patch.id)}
                            >
                              {isEditing ? '收起微调' : '微调'}
                            </button>
                          )}
                          <button
                            type="button"
                            className="vdiff-tool-btn"
                            onClick={() => {
                              const single = buildCombinedUnifiedPatch([patch]);
                              if (single) void copyWithFeedback(single, `已复制 ${basename(patch.file)}:${patch.line} 的补丁 Diff`);
                            }}
                          >
                            复制
                          </button>
                          {canApply && (
                            <button
                              type="button"
                              className={`vdiff-approve-btn${approved ? ' on' : ''}`}
                              aria-pressed={approved}
                              onClick={() => onTogglePatch(patch.id)}
                            >
                              {approved ? '已批准' : '批准'}
                            </button>
                          )}
                        </div>
                      </header>

                      <div className="vdiff-card-meta">
                        <button
                          type="button"
                          className="vdiff-file-link mono"
                          onClick={() => onOpenSource(patch.file, patch.line)}
                        >
                          {patch.file}:{patch.line}
                        </button>
                        <span>{patch.status === 'safe' ? patch.rationale : patch.guardNote}</span>
                      </div>

                      {isEditing && patch.replacement !== null && (
                        <div className="vdiff-edit-bar">
                          <div className="vdiff-edit-head">
                            <span>实时微调替换行（每次键入自动重跑护栏越界与二次安全审计）</span>
                            {wasEdited && (
                              <button
                                type="button"
                                className="text-btn"
                                onClick={() => onResetPatch(patch.id)}
                              >
                                恢复原建议
                              </button>
                            )}
                          </div>
                          <input
                            type="text"
                            className="vdiff-edit-input mono"
                            aria-label={`微调 ${patch.file} 第 ${patch.line} 行补丁`}
                            value={patch.replacement}
                            onChange={(event) => onEditPatch(patch.id, event.target.value)}
                            spellCheck={false}
                          />
                        </div>
                      )}

                      {diffLayout === 'split' ? (
                        <div className="vdiff-bench split mono" aria-label={`${basename(patch.file)} 双栏差异`}>
                          <div className="vdiff-split-head">
                            <span>修改前（原源码）</span>
                            <span>修改后（拟应用）</span>
                          </div>
                          {splitPairs.map((pair, idx) => {
                            const intra =
                              pair.leftKind === 'del' && pair.rightKind === 'add'
                                ? computeInlineDiffSegments(pair.leftText, pair.rightText)
                                : null;
                            return (
                              <div key={idx} className="vdiff-split-row">
                                <div className={`vdiff-cell side-${pair.leftKind}`}>
                                  <span className="vdiff-ln">{pair.leftLine ?? ''}</span>
                                  <span className="vdiff-sig">{pair.leftKind === 'del' ? '−' : ' '}</span>
                                  <span className="vdiff-code">
                                    {intra
                                      ? renderInlineSegments(intra.before, 'vdiff-hl-del')
                                      : pair.leftText || ' '}
                                  </span>
                                </div>
                                <div className={`vdiff-cell side-${pair.rightKind}`}>
                                  <span className="vdiff-ln">{pair.rightLine ?? ''}</span>
                                  <span className="vdiff-sig">{pair.rightKind === 'add' ? '+' : ' '}</span>
                                  <span className="vdiff-code">
                                    {intra
                                      ? renderInlineSegments(intra.after, 'vdiff-hl-add')
                                      : pair.rightText || ' '}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="vdiff-bench unified mono" aria-label={`${basename(patch.file)} 统一差异`}>
                          {patch.diffRows.map((row, idx) => {
                            const prev = patch.diffRows[idx - 1];
                            const next = patch.diffRows[idx + 1];
                            let content: ReactNode = row.text || ' ';
                            if (row.kind === 'del' && next?.kind === 'add') {
                              content = renderInlineSegments(
                                computeInlineDiffSegments(row.text, next.text).before,
                                'vdiff-hl-del',
                              );
                            } else if (row.kind === 'add' && prev?.kind === 'del') {
                              content = renderInlineSegments(
                                computeInlineDiffSegments(prev.text, row.text).after,
                                'vdiff-hl-add',
                              );
                            }
                            return (
                              <div key={idx} className={`vdiff-u-row side-${row.kind}`}>
                                <span className="vdiff-ln">{row.lineNumber}</span>
                                <span className="vdiff-sig">
                                  {row.kind === 'del' ? '−' : row.kind === 'add' ? '+' : ' '}
                                </span>
                                <span className="vdiff-code">{content}</span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {rightTab === 'guard' && (
        <div className="vdiff-scroll vdiff-pad">
          <div className="guard-group">
            <div className="guard-group-head">
              <h3>允许修改靶点</h3>
              <span className="mono">{targetPaths.length} 个文件</span>
            </div>
            <p className="guard-group-note">智能体仅被允许在这些文件内提出最小改动。</p>
            {targetPaths.length === 0 ? (
              <p className="guard-empty">当前尚未圈定修改靶点。</p>
            ) : (
              <ul className="guard-file-list">
                {targetPaths.map((item) => (
                  <li key={item.path}>
                    <button
                      type="button"
                      className="vdiff-file-link mono"
                      onClick={() => onOpenSource(item.path)}
                    >
                      {item.path}
                    </button>
                    <span>{item.reason}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="guard-group">
            <div className="guard-group-head">
              <h3>绝对冻结白名单（只读）</h3>
              <span className="mono">{frozenPaths.length} 个文件</span>
            </div>
            <p className="guard-group-note">
              任何指向冻结文件的补丁都将被护栏防火墙强制拦截，复扫时同步核对 FNV-1a 内容哈希。
            </p>
            {frozenPaths.length === 0 ? (
              <p className="guard-empty">当前范围没有关联冻结文件。</p>
            ) : (
              <ul className="guard-file-list frozen">
                {frozenPaths.map((item) => (
                  <li key={item.path}>
                    <button
                      type="button"
                      className="vdiff-file-link mono"
                      onClick={() => onOpenSource(item.path)}
                    >
                      {item.path}
                    </button>
                    <span>{item.reason}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {rightTab === 'targets' && (
        <div className="vdiff-scroll vdiff-pad">
          <div className="guard-group-head">
            <h3>本次修复目标</h3>
            <button type="button" className="text-btn" onClick={onGoRisks}>
              前往风险中心 →
            </button>
          </div>
          {targetFindings.length === 0 ? (
            <p className="guard-empty">当前项目没有待修复风险，可直接向智能体咨询架构优化。</p>
          ) : (
            <ul className="vdiff-target-list">
              {targetFindings.map((item) => {
                const isChecked = checkedFindingSet.has(item.id);
                return (
                  <li key={item.id}>
                    <label className="vdiff-target-row">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={(event) => onToggleFinding(item.id, event.target.checked)}
                      />
                      <span className="vdiff-target-copy">
                        <span className="vdiff-target-head">
                          <span className={`severity-text ${item.severity}`}>
                            {SEVERITY_LABEL[item.severity]}
                          </span>
                          <span className="mono">{item.ruleId}</span>
                        </span>
                        <strong>{item.title}</strong>
                      </span>
                    </label>
                    <button
                      type="button"
                      className="vdiff-file-link mono"
                      onClick={() => onOpenSource(item.file, item.line)}
                    >
                      {item.file}:{item.line}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </aside>
  );
}
