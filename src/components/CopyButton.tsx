import { useEffect, useRef, useState } from 'react';
import { notify } from '../state/toast';
import type { MouseEvent as ReactMouseEvent } from 'react';

interface Props {
  value: string;
  label?: string;
  title?: string;
  className?: string;
}

export function CopyButton({ value, label = '复制', title, className = '' }: Props) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timer = useRef<number | undefined>(undefined);
  const request = useRef(0);
  useEffect(
    () => () => {
      request.current++;
      window.clearTimeout(timer.current);
    },
    [],
  );
  const copied = status === 'copied';
  const feedback = copied ? '已复制' : status === 'failed' ? '复制失败' : '';

  const copy = async (event: ReactMouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    const id = ++request.current;
    window.clearTimeout(timer.current);
    let success = false;
    try {
      await navigator.clipboard.writeText(value);
      success = true;
    } catch {
      if (id !== request.current) return;
      const previous = document.activeElement;
      const area = document.createElement('textarea');
      area.value = value;
      area.readOnly = true;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      try {
        area.select();
        success = document.execCommand('copy');
      } catch {
        success = false;
      } finally {
        const restoreFocus = document.activeElement === area;
        area.remove();
        if (restoreFocus && previous instanceof HTMLElement && previous.isConnected) {
          previous.focus({ preventScroll: true });
        }
      }
    }
    if (id !== request.current) return;
    setStatus(success ? 'copied' : 'failed');
    if (!success)
      notify('无法写入剪贴板。请允许剪贴板权限后重试。', { tone: 'warn', key: 'clipboard-failed' });
    timer.current = window.setTimeout(() => setStatus('idle'), success ? 1400 : 3200);
  };

  return (
    <button
      className={`copy-btn${copied ? ' copied' : ''} ${className}`.trim()}
      type="button"
      title={feedback || (title ?? label)}
      aria-label={feedback || (title ?? label)}
      onClick={(event) => void copy(event)}
    >
      <svg viewBox="0 0 14 14" fill="none" aria-hidden="true">
        {copied ? (
          <path d="m2.6 7.2 2.8 2.8 6-6" />
        ) : (
          <>
            <rect x="4.2" y="4.2" width="6.4" height="6.4" rx="1" />
            <path d="M3.2 9.8H2.8A1.4 1.4 0 0 1 1.4 8.4V2.8A1.4 1.4 0 0 1 2.8 1.4h5.6a1.4 1.4 0 0 1 1.4 1.4v.4" />
          </>
        )}
      </svg>
      <span>{feedback || label}</span>
    </button>
  );
}
