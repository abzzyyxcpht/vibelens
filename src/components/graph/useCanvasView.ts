import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { useAppStore } from '../../state/store';
import type { Layout } from './layout';

export interface CanvasView {
  zoom: number;
  x: number;
  y: number;
}

export const MIN_ZOOM = 0.16;
export const MAX_ZOOM = 2.5;
const RESET_VIEW: CanvasView = { zoom: 1, x: 0, y: 0 };

function isTypingTarget(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  return Boolean(
    element &&
      (element.tagName === 'INPUT' ||
        element.tagName === 'TEXTAREA' ||
        element.tagName === 'SELECT' ||
        element.isContentEditable),
  );
}

/**
 * 画布视口：尺寸监听、R 键复位、Ctrl/⌘ + 滚轮缩放与拖拽平移。
 * 平移与缩放只改外层 transform，不触发节点与边的重算。
 */
export function useCanvasView(nodeCount: number) {
  const stageRef = useRef<HTMLDivElement>(null);
  const panRef = useRef<{ startX: number; startY: number; baseX: number; baseY: number } | null>(null);
  const [size, setSize] = useState({ width: 900, height: 520 });
  const [view, setView] = useState<CanvasView>(RESET_VIEW);
  const resetView = useCallback(() => setView(RESET_VIEW), []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      setSize({ width: Math.max(320, rect.width), height: Math.max(240, rect.height) });
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'r' && event.key !== 'R') return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (useAppStore.getState().overlay !== 'none') return;
      if (isTypingTarget(event.target)) return;
      setView(RESET_VIEW);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (event: WheelEvent) => {
      // 空态落地页覆盖在画布上：滚轮必须交给 landing-wrap 滚动，不能被子图缩放拦截。
      const target = event.target as HTMLElement | null;
      if (target?.closest('.landing-wrap')) return;
      if (stage.querySelector('.landing-wrap')) return;
      // 画布没有节点时没有任何可缩放的内容，滚轮必须原样放行。
      if (nodeCount === 0 || (!event.ctrlKey && !event.metaKey)) return;
      const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.zoom * (event.deltaY < 0 ? 1.12 : 0.89)));
      // 已到缩放边界时不再拦截，否则滚轮会「卡死」在这里。
      if (next === view.zoom) return;
      event.preventDefault();
      setView((current) => ({ ...current, zoom: next }));
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, [nodeCount, view.zoom]);

  const panHandlers = {
    onPointerDown(event: ReactPointerEvent<SVGRectElement>) {
      panRef.current = { startX: event.clientX, startY: event.clientY, baseX: view.x, baseY: view.y };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove(event: ReactPointerEvent<SVGRectElement>) {
      const pan = panRef.current;
      if (!pan) return;
      setView((current) => ({
        ...current,
        x: pan.baseX + (event.clientX - pan.startX),
        y: pan.baseY + (event.clientY - pan.startY),
      }));
    },
    onPointerUp() {
      panRef.current = null;
    },
    onPointerCancel() {
      panRef.current = null;
    },
  };

  const translateX = (size.width - size.width * view.zoom) / 2 + view.x;
  const translateY = 10 + view.y;

  /** 让某个布局节点进入视口中心（保持当前缩放）。 */
  const centerOn = useCallback(
    (item: { x: number; y: number; w: number; h: number }) => {
      setView((current) => ({
        ...current,
        x: current.zoom * (size.width / 2 - item.x - item.w / 2),
        y: size.height / 2 - 10 - current.zoom * (item.y + item.h / 2),
      }));
    },
    [size.width, size.height],
  );

  return { stageRef, size, view, setView, resetView, panHandlers, translateX, translateY, centerOn };
}

/** 选中节点不在视口内时自动居中；窄屏保持四层全图可见，不自动平移。 */
export function useAutoCenter(
  origin: string,
  layout: Layout,
  size: { width: number; height: number },
  setView: (update: (current: CanvasView) => CanvasView) => void,
): void {
  useEffect(() => {
    if (!origin) return;
    const item = layout.byId.get(origin);
    if (!item) return;
    if (size.width < 560) return;
    setView((current) => {
      const scale = current.zoom;
      const top = 10 + item.y * scale + current.y;
      const left = (size.width - size.width * scale) / 2 + item.x * scale + current.x;
      const visible =
        top >= 0 && top + item.h * scale <= size.height - 35 && left >= 0 && left + item.w * scale <= size.width;
      if (visible) return current;
      return {
        ...current,
        x: scale * (size.width / 2 - item.x - item.w / 2),
        y: size.height / 2 - 10 - scale * (item.y + item.h / 2),
      };
    });
  }, [origin, layout, size.width, size.height, setView]);
}
