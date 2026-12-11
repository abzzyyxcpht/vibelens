import { useEffect, useRef } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';

const SELECTOR =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]';

export function useDialogFocus<T extends HTMLElement>(initialSelector: string) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const card = ref.current;
    if (!card) return;
    const previous = document.activeElement as HTMLElement | null;
    const initial = [...card.querySelectorAll<HTMLElement>(initialSelector)].find(
      (el) => el.getClientRects().length,
    );
    (initial ?? card).focus({ preventScroll: true });
    return () => {
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [initialSelector]);

  function trapTab(event: ReactKeyboardEvent<HTMLElement>) {
    if (event.key !== 'Tab' || !ref.current) return;
    const elements = [...ref.current.querySelectorAll<HTMLElement>(SELECTOR)].filter(
      (el) => el.tabIndex >= 0 && el.getClientRects().length > 0,
    );
    const from = document.activeElement;
    const target =
      event.shiftKey && (from === elements[0] || from === ref.current)
        ? elements.at(-1)
        : !event.shiftKey && from === elements.at(-1)
          ? elements[0]
          : null;
    if (target) {
      event.preventDefault();
      target.focus();
    }
  }
  return { ref, trapTab };
}
