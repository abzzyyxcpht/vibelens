import type { ReactNode } from 'react';

interface OverlayShellProps {
  title: string;
  caption?: string;
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
}

export function OverlayShell({ title, caption, wide, onClose, children }: OverlayShellProps) {
  return (
    <div className="vl-overlay" role="dialog" aria-modal="true" aria-label={title}>
      <button className="vl-overlay-scrim" type="button" aria-label="关闭浮层" onClick={onClose} />
      <section className={`vl-overlay-card${wide ? ' wide' : ''}`}>
        <header className="vl-overlay-head">
          <div>
            <h2>{title}</h2>
            {caption && <p>{caption}</p>}
          </div>
          <button className="vl-close" type="button" onClick={onClose}>
            关闭
          </button>
        </header>
        <div className="vl-overlay-body">{children}</div>
      </section>
    </div>
  );
}
