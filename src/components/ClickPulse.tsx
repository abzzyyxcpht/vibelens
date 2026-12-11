import { useEffect } from 'react';

const INTERACTIVE = 'button, .tab, .defect-row, .sample-card, .route-row, [role="button"]';

/**
 * 全局点击脉冲：在指针落点生成一个 460ms 的细线圆环。
 * 只做视觉反馈，不改变任何布局与业务状态；降低动态偏好时自动关闭。
 */
export function ClickPulse() {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');


    const onPointerDown = (event: PointerEvent) => {
      if (reduced.matches || document.documentElement.dataset.motion === 'reduced') return;
      const origin = event.target as Element | null;
      if (!origin || typeof origin.closest !== 'function') return;
      const element = origin.closest(INTERACTIVE) as HTMLElement | null;
      if (!element) return;
      if (element.hasAttribute('disabled') || element.getAttribute('aria-disabled') === 'true') return;

      const rect = element.getBoundingClientRect();
      const size = Math.min(42, Math.max(rect.width, rect.height, 24));
      const ring = document.createElement('span');
      ring.className = 'click-pulse';
      ring.style.left = `${event.clientX}px`;
      ring.style.top = `${event.clientY}px`;
      ring.style.width = `${size}px`;
      ring.style.height = `${size}px`;
      ring.style.setProperty(
        '--pulse-color',
        element.classList.contains('primary') ? 'var(--on-accent)' : 'var(--indigo)',
      );
      document.body.appendChild(ring);
      window.setTimeout(() => ring.remove(), 520);
    };

    document.addEventListener('pointerdown', onPointerDown, { passive: true });
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, []);

  return null;
}
