import { useMemo, useState } from 'react';
import {
  AGENT_EXECUTION_MODES,
  extractActiveMention,
  filterAttachFiles,
  filterSlashCommands,
  type AgentExecutionMode,
  type SlashCommandSpec,
} from '../../core/agent/workbench';
import type { SourceFile } from '../../core/types';
import { formatNumber } from '../../core/utils/hash';
import { basename } from '../../core/utils/path';

export interface AgentComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (text: string) => void;
  onSlashAction: (cmd: SlashCommandSpec) => void;
  onStop: () => void;
  sending: boolean;
  personaName: string;
  execMode: AgentExecutionMode;
  onExecModeChange: (mode: AgentExecutionMode) => void;
  files: SourceFile[];
  attachedPaths: string[];
  onToggleAttach: (path: string) => void;
  contextBudget: { activeTokens: number; savedPercent: number };
  providerLabel: string;
  providerReady: boolean;
  onOpenModelSettings: () => void;
}

/** 对标顶级编码 Agent 的底部指令台：支持 `/` 斜杠命令弹窗、`@文件` 上下文挂载、三态执行模式与中断控制。 */
export function AgentComposer({
  value,
  onChange,
  onSubmit,
  onSlashAction,
  onStop,
  sending,
  personaName,
  execMode,
  onExecModeChange,
  files,
  attachedPaths,
  onToggleAttach,
  contextBudget,
  providerLabel,
  providerReady,
  onOpenModelSettings,
}: AgentComposerProps) {
  const [slashIndex, setSlashIndex] = useState(0);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);

  const slashMatches = useMemo(() => filterSlashCommands(value), [value]);
  const slashOpen = value.trimStart().startsWith('/') && slashMatches.length > 0;
  const safeSlashIndex = slashMatches.length > 0 ? slashIndex % slashMatches.length : 0;

  const activeMention = useMemo(() => (slashOpen ? null : extractActiveMention(value)), [slashOpen, value]);
  const mentionMatches = useMemo(
    () => (activeMention ? filterAttachFiles(files, activeMention.query, attachedPaths, 8) : []),
    [activeMention, files, attachedPaths],
  );
  const mentionOpen = activeMention !== null && mentionMatches.length > 0;
  const safeMentionIndex = mentionMatches.length > 0 ? mentionIndex % mentionMatches.length : 0;

  const sortedFiles = useMemo(
    () => [...files].sort((a, b) => a.path.localeCompare(b.path)).slice(0, 60),
    [files],
  );

  const runSlash = (cmd: SlashCommandSpec) => {
    onChange('');
    setSlashIndex(0);
    if (cmd.kind === 'action') {
      onSlashAction(cmd);
    } else {
      onSubmit(cmd.prompt);
    }
  };

  const applyMention = (file: SourceFile) => {
    if (!attachedPaths.includes(file.path)) {
      onToggleAttach(file.path);
    }
    if (activeMention) {
      const before = value.slice(0, activeMention.start).trimEnd();
      onChange(before ? `${before} ` : '');
    }
    setMentionIndex(0);
  };

  return (
    <div className="composer-shell">
      {slashOpen && (
        <div className="slash-menu" role="listbox" aria-label="斜杠命令建议">
          {slashMatches.map((cmd, idx) => (
            <button
              key={cmd.command}
              type="button"
              role="option"
              aria-selected={idx === safeSlashIndex}
              className={`slash-item${idx === safeSlashIndex ? ' active' : ''}`}
              onMouseDown={(event) => {
                event.preventDefault();
                runSlash(cmd);
              }}
            >
              <code className="mono">{cmd.command}</code>
              <strong>{cmd.label}</strong>
              <span>{cmd.description}</span>
            </button>
          ))}
        </div>
      )}

      {mentionOpen && (
        <div className="slash-menu mention-menu" role="listbox" aria-label="快捷挂载文件建议">
          {mentionMatches.map((file, idx) => {
            const attached = attachedPaths.includes(file.path);
            return (
              <button
                key={file.path}
                type="button"
                role="option"
                aria-selected={idx === safeMentionIndex}
                className={`mention-item${idx === safeMentionIndex ? ' active' : ''}`}
                onMouseDown={(event) => {
                  event.preventDefault();
                  applyMention(file);
                }}
              >
                <code className="mono">@{basename(file.path)}</code>
                <span className="mono">{file.path}</span>
                <em>{attached ? '已挂载' : 'Enter 挂载'}</em>
              </button>
            );
          })}
        </div>
      )}

      {pickerOpen && (
        <div className="attach-popover" role="dialog" aria-label="挂载上下文文件">
          <div className="attach-popover-head">
            <span>选择要显式挂载给智能体的源码文件</span>
            <button type="button" className="text-btn" onClick={() => setPickerOpen(false)}>
              完成
            </button>
          </div>
          <div className="attach-popover-list">
            {sortedFiles.map((file) => {
              const active = attachedPaths.includes(file.path);
              return (
                <button
                  key={file.path}
                  type="button"
                  className={`attach-option mono${active ? ' on' : ''}`}
                  aria-pressed={active}
                  onClick={() => onToggleAttach(file.path)}
                >
                  <span>{active ? '✓' : '+'}</span>
                  <span>{file.path}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <form
        className="composer-box"
        onSubmit={(event) => {
          event.preventDefault();
          if (slashOpen && slashMatches[safeSlashIndex]) {
            runSlash(slashMatches[safeSlashIndex]);
            return;
          }
          if (mentionOpen && mentionMatches[safeMentionIndex]) {
            applyMention(mentionMatches[safeMentionIndex]);
            return;
          }
          onSubmit(value);
        }}
      >
        <div className="composer-context-bar">
          <div className="composer-chips">
            <button
              type="button"
              className="ctx-add-btn mono"
              aria-expanded={pickerOpen}
              onClick={() => setPickerOpen((prev) => !prev)}
            >
              @ 挂载文件
            </button>
            <button
              type="button"
              className="ctx-add-btn mono"
              onClick={() => onChange('/')}
            >
              / 命令
            </button>
            {attachedPaths.map((path) => (
              <span key={path} className="ctx-file-chip mono" title={path}>
                @{basename(path)}
                <button
                  type="button"
                  aria-label={`移除挂载 ${path}`}
                  onClick={() => onToggleAttach(path)}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          <span className="composer-budget mono" title="估算发往模型的精简上下文 Token 与相对全仓的压缩比例">
            约 {formatNumber(contextBudget.activeTokens)} tok
            {contextBudget.savedPercent > 0 ? ` · 压缩 ${contextBudget.savedPercent}%` : ''}
          </span>
        </div>

        <textarea
          className="composer-input"
          value={value}
          rows={2}
          aria-label="向修复智能体发送指令"
          placeholder={`向「${personaName}」下达指令，输入 / 唤起命令或 @ 挂载文件（Ctrl / ⌘ + Enter 执行）`}
          onChange={(event) => {
            onChange(event.target.value);
            setSlashIndex(0);
            setMentionIndex(0);
          }}
          onKeyDown={(event) => {
            if (slashOpen) {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setSlashIndex((i) => (i + 1) % slashMatches.length);
                return;
              }
              if (event.key === 'ArrowUp') {
                event.preventDefault();
                setSlashIndex((i) => (i - 1 + slashMatches.length) % slashMatches.length);
                return;
              }
              if (event.key === 'Escape') {
                event.preventDefault();
                onChange('');
                return;
              }
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                runSlash(slashMatches[safeSlashIndex]);
                return;
              }
            }
            if (mentionOpen) {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setMentionIndex((i) => (i + 1) % mentionMatches.length);
                return;
              }
              if (event.key === 'ArrowUp') {
                event.preventDefault();
                setMentionIndex((i) => (i - 1 + mentionMatches.length) % mentionMatches.length);
                return;
              }
              if (event.key === 'Escape' && activeMention) {
                event.preventDefault();
                onChange(value.slice(0, activeMention.start));
                return;
              }
              if ((event.key === 'Enter' && !event.shiftKey) || event.key === 'Tab') {
                event.preventDefault();
                applyMention(mentionMatches[safeMentionIndex]);
                return;
              }
            }
            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
              event.preventDefault();
              onSubmit(value);
            }
          }}
        />

        <div className="composer-foot">
          <div className="composer-controls-left">
            <div className="exec-mode-seg" role="group" aria-label="智能体执行模式">
              {AGENT_EXECUTION_MODES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={execMode === item.id ? 'on' : ''}
                  aria-pressed={execMode === item.id}
                  title={item.description}
                  onClick={() => onExecModeChange(item.id)}
                >
                  <span className="mono">{item.short}</span>
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              className="composer-model-pill"
              title="点击切换或配置模型供应商"
              onClick={onOpenModelSettings}
            >
              <span className={`agent-provider-dot${providerReady ? ' on' : ''}`} aria-hidden="true" />
              <span className="mono">{providerLabel}</span>
            </button>
          </div>

          <div className="composer-controls-right">
            {sending ? (
              <button type="button" className="btn danger-outline" onClick={onStop}>
                停止生成
              </button>
            ) : (
              <button type="submit" className="btn primary" disabled={!value.trim()}>
                执行指令
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}
