import { useDialogFocus } from './useDialogFocus';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';

interface OverlayShellProps {
  title: string;
  caption?: string;
  wide?: boolean;
  /** 内容区不再内边距，由调用方自己排版（如源码显微镜的三栏）。 */
  flush?: boolean;
  initialFocus?: string;
  onClose: () => void;
  children: ReactNode;
}

/**
 * 浮层外壳，统一三件事：打开时把焦点移进来并在 Tab 内循环；Esc 关闭并拦住全局快捷键；
 * 关闭后把焦点还给触发它的元素。
 */
export function OverlayShell({ title, caption, wide, flush, initialFocus, onClose, children }: OverlayShellProps) {
  const { ref: cardRef, trapTab } = useDialogFocus<HTMLElement>(initialFocus ?? 'input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), .vl-close');
  const onKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    } else trapTab(event);
  };

  return (
    <div className="vl-overlay" role="dialog" aria-modal="true" aria-label={title}>
      <button className="vl-overlay-scrim" type="button" aria-label="关闭浮层" onClick={onClose} />
      <section
        ref={cardRef}
        className={`vl-overlay-card${wide ? ' wide' : ''}${flush ? ' flush' : ''}`}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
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
