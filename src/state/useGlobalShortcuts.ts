import { useEffect, useRef } from 'react';
import { create } from 'zustand';
import { chordPrefix, resolveShortcut } from '../core/shortcuts';
import { eventTokens, SHORTCUTS, stepMatches } from '../core/shortcuts';
import { SAMPLE_PROJECTS } from '../samples/manifest';
import { toggledTheme, useAppStore } from './store';
import type { AppState } from './store';

/** 和弦等待态：按了 G 之后、第二个键之前，界面底部给出提示。 */
export const useChordStore = create<{ pending: string | null; set(id: string | null): void }>()((set) => ({
  pending: null,
  set: (pending) => set({ pending }),
}));

/** 和弦第二步的等待时限；超时回到空闲，避免界面一直挂着「G _」。 */
export const CHORD_WINDOW_MS = 1600;

function isTypingTarget(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  if (!element) return false;
  return (
    element.tagName === 'INPUT' ||
    element.tagName === 'TEXTAREA' ||
    element.tagName === 'SELECT' ||
    element.isContentEditable
  );
}

export const CANVAS_RESET_EVENT = 'vibelens:canvas-reset';
export const CANVAS_FIT_EVENT = 'vibelens:canvas-fit-impact';

function runShortcut(id: string, state: AppState): void {
  switch (id) {
    case 'go-overview':
      state.setView('overview');
      break;
    case 'go-architecture':
      state.setView('architecture');
      break;
    case 'go-risks':
      state.setView('risks');
      break;
    case 'go-repair':
      state.setView('repair');
      break;
    case 'go-timeline':
      state.setView('timeline');
      break;
    case 'go-launch':
      state.setView('launch');
      break;
    case 'compile':
      state.compileContract();
      break;
    case 'sample-1':
    case 'sample-2':
    case 'sample-3':
    case 'sample-4': {
      const sample = SAMPLE_PROJECTS[Number(id.slice(-1)) - 1];
      if (sample) void state.loadSample(sample.id);
      break;
    }
    case 'theme':
      state.setTheme(toggledTheme(state.theme));
      break;
    case 'help':
      state.setOverlay('shortcuts');
      break;
    case 'canvas-reset':
      window.dispatchEvent(new Event(CANVAS_RESET_EVENT));
      break;
    case 'canvas-fit-impact':
      window.dispatchEvent(new Event(CANVAS_FIT_EVENT));
      break;
    default:
      break;
  }
}

function focusSearch(view: string): boolean {
  const targetId = view === 'risks' ? 'risk-search' : view === 'architecture' ? 'graph-search' : null;
  const input = targetId ? (document.getElementById(targetId) as HTMLInputElement | null) : null;
  if (!input) return false;
  input.focus();
  input.select();
  return true;
}

/**
 * 全局快捷键的唯一入口。规则：
 * - Ctrl / ⌘ 组合在任何位置生效（命令面板、搜索）；
 * - 其余按键在输入框内不响应；
 * - 浮层打开时只响应 Esc（分层退出：先关浮层，再清除选中），其余交给浮层自己；
 * - 两步和弦在时限内等待第二个键。
 */
export function useGlobalShortcuts(): void {
  const timer = useRef<number | null>(null);

  useEffect(() => {
    const clearChord = () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = null;
      useChordStore.getState().set(null);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      const tokens = eventTokens(event);
      if (tokens.length === 0) return;
      const typing = isTypingTarget(event.target);
      const modified = tokens.includes('ctrl') || tokens.includes('meta') || tokens.includes('alt');
      if (typing && !modified && event.key !== 'Escape') return;

      const state = useAppStore.getState();
      const overlayOpen = state.overlay !== 'none';
      const isEscape = tokens.length === 1 && tokens[0] === 'escape';

      if (isEscape) {
        if (overlayOpen) {
          event.preventDefault();
          state.setOverlay('none');
        } else if (state.selectedPath || state.selectedPackageName || state.selectedFindingId) {
          event.preventDefault();
          state.clearSelection();
        }
        clearChord();
        return;
      }

      // Ctrl / ⌘+K 在任何状态下都是开关键：浮层里再按一次关闭命令面板。
      if (stepMatches('Ctrl+K', 0, tokens)) {
        event.preventDefault();
        state.setOverlay(state.overlay === 'palette' ? 'none' : 'palette');
        return;
      }

      if (overlayOpen) return;

      const outcome = resolveShortcut(SHORTCUTS, tokens, useChordStore.getState().pending, {
        project: state.phase === 'ready' && state.files.length > 0,
        view: state.view,
        landing: !(state.phase === 'ready' && state.files.length > 0),
      });
      if (outcome.type === 'chord') {
        event.preventDefault();
        // 只记住前缀（如 g），第二个键在所有同前缀的和弦里解析。
        useChordStore.getState().set(chordPrefix(outcome.shortcut.keys));
        if (timer.current !== null) window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => {
          timer.current = null;
          useChordStore.getState().set(null);
        }, CHORD_WINDOW_MS);
        return;
      }
      clearChord();
      if (outcome.type !== 'run') return;
      if (outcome.shortcut.id === 'search') {
        if (focusSearch(state.view)) event.preventDefault();
        return;
      }
      event.preventDefault();
      runShortcut(outcome.shortcut.id, state);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      clearChord();
    };
  }, []);
}
