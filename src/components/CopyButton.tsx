import { useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';

interface Props {
  value: string;
  label?: string;
  title?: string;
  className?: string;
}

export function CopyButton({ value, label = '复制', title, className = '' }: Props) {
  const [copied, setCopied] = useState(false);

  const copy = async (event: ReactMouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const area = document.createElement('textarea');
      area.value = value;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      document.body.removeChild(area);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };

  return (
    <button
      className={`copy-btn${copied ? ' copied' : ''} ${className}`.trim()}
      type="button"
      title={copied ? '已复制' : (title ?? label)}
      aria-label={copied ? '已复制' : (title ?? label)}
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
      <span>{copied ? '已复制' : label}</span>
    </button>
  );
}
