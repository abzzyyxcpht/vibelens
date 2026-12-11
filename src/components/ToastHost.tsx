import { useEffect, useState } from 'react';
import { useToastStore } from '../state/toast';
import { CHORD_WINDOW_MS, useChordStore } from '../state/useGlobalShortcuts';
import { chordPrefix, formatKeyToken, parseKeys, SHORTCUTS } from '../core/shortcuts';

/** 操作反馈：导出、编译、复制等「已发生」的结果。悬停时暂停倒计时，避免读不完就消失。 */
export function ToastHost() {
  const items = useToastStore((state) => state.items);
  const remove = useToastStore((state) => state.remove);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused || items.length === 0) return;
    const timers = items.map((toast) => window.setTimeout(() => remove(toast.id), toast.duration));
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [items, paused, remove]);

  return (
    <div
      className="toast-host"
      role="region"
      aria-label="操作反馈"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      {items.map((toast) => (
        <div
          key={toast.id}
          className={`toast ${toast.tone}`}
          role={toast.tone === 'danger' ? 'alert' : 'status'}
          onMouseEnter={() => setPaused(true)}
        >
          <i className="toast-dot" aria-hidden="true" />
          <span className="toast-message">{toast.message}</span>
          {toast.action && (
            <button
              className="toast-action"
              type="button"
              onClick={() => {
                toast.action?.run();
                remove(toast.id);
              }}
            >
              {toast.action.label}
            </button>
          )}
          <button className="toast-close" type="button" aria-label="关闭这条提示" onClick={() => remove(toast.id)}>
            <svg viewBox="0 0 12 12" width="12" height="12" fill="none" aria-hidden="true">
              <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" />
            </svg>
          </button>
        </div>
      ))}
    </div>
  );
}

/** 和弦等待提示：按下前缀键后在底部中央显示「G _」与当前可接的键，超时自动消失。 */
export function ChordHint() {
  const pending = useChordStore((state) => state.pending);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!pending) {
      setVisible(false);
      return;
    }
    setVisible(true);
    const timer = window.setTimeout(() => setVisible(false), CHORD_WINDOW_MS);
    return () => window.clearTimeout(timer);
  }, [pending]);

  if (!pending || !visible) return null;
  // 可接的键从注册表里按前缀实时取，新增和弦不需要再改这里。
  const options = SHORTCUTS.filter((shortcut) => chordPrefix(shortcut.keys) === pending)
    .map((shortcut) => {
      const second = parseKeys(shortcut.keys)[1];
      return `${second.map((token) => formatKeyToken(token)).join('')} ${shortcut.label.replace(/^前往/, '')}`;
    })
    .join(' · ');
  return (
    <div className="chord-hint" role="status" aria-live="polite">
      <kbd>{pending.split('+').map((token) => formatKeyToken(token)).join('')}</kbd>
      <span className="chord-wait" aria-hidden="true">
        _
      </span>
      <span className="chord-options">{options}</span>
    </div>
  );
}
