import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { create } from 'zustand';
import { Icon } from './icons';
import type { IconName } from './icons';

export interface ContextMenuItem {
  id: string;
  label: string;
  /** 右侧的灰色补充说明，例如快捷键或数量。 */
  hint?: string;
  icon?: IconName;
  /** 破坏性或「移除」类动作，用阻断色。 */
  danger?: boolean;
  disabled?: boolean;
  run: () => void;
}

interface MenuState {
  open: boolean;
  x: number;
  y: number;
  label: string;
  items: ContextMenuItem[];
  show(x: number, y: number, items: ContextMenuItem[], label: string): void;
  hide(): void;
}

export const useContextMenuStore = create<MenuState>()((set) => ({
  open: false,
  x: 0,
  y: 0,
  label: '',
  items: [],
  show: (x, y, items, label) => set({ open: true, x, y, items, label }),
  hide: () => set({ open: false, items: [] }),
}));

/**
 * 打开右键菜单。没有可用项时不拦截浏览器默认菜单。
 * 调用方在 onContextMenu 里传入当前对象，菜单内容始终基于点击那一刻的真实数据。
 */
export function openContextMenu(
  event: { clientX: number; clientY: number; preventDefault(): void; stopPropagation(): void },
  items: ContextMenuItem[],
  label: string,
): void {
  if (items.length === 0) return;
  event.preventDefault();
  event.stopPropagation();
  useContextMenuStore.getState().show(Math.round(event.clientX), Math.round(event.clientY), items, label);
}

const FOCUSABLE = '[role="menuitem"]:not([aria-disabled="true"])';

/** 全局唯一的右键菜单宿主：定位在指针处，贴边时自动收回视口内。 */
export function ContextMenuHost() {
  const { open, x, y, label, items } = useContextMenuStore();
  const menuRef = useRef<HTMLDivElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);
  const [active, setActive] = useState(0);

  useEffect(() => {
    if (!open) return;
    setActive(Math.max(0, items.findIndex((item) => !item.disabled)));
  }, [open, items]);

  // 渲染时先隐藏；在同一个布局效果里量尺寸、校正位置、显示并把焦点移进来。
  // 不能拆到普通效果里：布局效果触发的同步重渲染会先于它执行，那时菜单还不可见，focus() 会静默失败。
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!open || !menu) return;
    if (!restoreRef.current) restoreRef.current = document.activeElement as HTMLElement | null;
    const box = menu.getBoundingClientRect();
    const maxX = window.innerWidth - box.width - 8;
    const maxY = window.innerHeight - box.height - 8;
    menu.style.left = `${Math.max(8, Math.min(x, maxX))}px`;
    menu.style.top = `${Math.max(8, Math.min(y, maxY))}px`;
    menu.style.visibility = 'visible';
    menu.querySelector<HTMLElement>(FOCUSABLE)?.focus({ preventScroll: true });
  }, [open, x, y]);

  // 关闭后把焦点还给打开前的元素。
  useEffect(() => {
    if (!open) return;
    return () => {
      const previous = restoreRef.current;
      restoreRef.current = null;
      if (previous && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, [open]);

  // 点到菜单外面、窗口失焦、页面滚动或尺寸变化都关闭菜单。
  useEffect(() => {
    if (!open) return;
    const close = () => useContextMenuStore.getState().hide();
    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) close();
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
    window.addEventListener('wheel', close, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('blur', close);
      window.removeEventListener('resize', close);
      window.removeEventListener('wheel', close, true);
    };
  }, [open]);

  if (!open) return null;

  const run = (item: ContextMenuItem | undefined) => {
    if (!item || item.disabled) return;
    useContextMenuStore.getState().hide();
    item.run();
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const enabled = items.filter((item) => !item.disabled);
    if (enabled.length === 0) return;
    const current = enabled.indexOf(items[active]) >= 0 ? items[active] : enabled[0];
    const index = enabled.indexOf(current);
    if (event.key === 'Escape') {
      // 只关菜单：不能再让全局 Esc 把选中项一并清掉。
      event.preventDefault();
      event.stopPropagation();
      useContextMenuStore.getState().hide();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = (index + (event.key === 'ArrowDown' ? 1 : -1) + enabled.length) % enabled.length;
      setActive(items.indexOf(enabled[next]));
      menuRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE)[next]?.focus();
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      const next = event.key === 'Home' ? 0 : enabled.length - 1;
      setActive(items.indexOf(enabled[next]));
      menuRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE)[next]?.focus();
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      run(current);
    } else if (event.key === 'Tab') {
      event.preventDefault();
      useContextMenuStore.getState().hide();
    }
  };

  return (
    <div
      ref={menuRef}
      className="ctx-menu"
      role="menu"
      aria-label={label}
      style={{ left: x, top: y, visibility: 'hidden' }}
      onKeyDown={onKeyDown}
    >
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          role="menuitem"
          aria-disabled={item.disabled || undefined}
          className={
            'ctx-item' +
            (items[active]?.id === item.id ? ' active' : '') +
            (item.danger ? ' danger' : '') +
            (item.disabled ? ' disabled' : '')
          }
          tabIndex={-1}
          onMouseEnter={() => setActive(items.indexOf(item))}
          onClick={() => run(item)}
        >
          {item.icon && <Icon name={item.icon} size={15} />}
          <span className="ctx-label">{item.label}</span>
          {item.hint && <span className="ctx-hint">{item.hint}</span>}
        </button>
      ))}
    </div>
  );
}
