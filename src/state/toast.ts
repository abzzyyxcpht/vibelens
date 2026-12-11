import { create } from 'zustand';

export type ToastTone = 'neutral' | 'ok' | 'warn' | 'danger';

export interface ToastAction {
  label: string;
  run: () => void;
}

export interface ToastItem {
  id: number;
  /** 同 key 的通知互相替换，连续操作不会堆叠一排相同提示。 */
  key: string;
  message: string;
  tone: ToastTone;
  action?: ToastAction;
  duration: number;
}

interface ToastState {
  items: ToastItem[];
  push(item: Omit<ToastItem, 'id'>): void;
  remove(id: number): void;
}

const MAX_VISIBLE = 3;
let sequence = 0;

export const useToastStore = create<ToastState>()((set) => ({
  items: [],
  push(item) {
    sequence += 1;
    const id = sequence;
    set((state) => {
      const rest = state.items.filter((toast) => toast.key !== item.key);
      return { items: [...rest, { ...item, id }].slice(-MAX_VISIBLE) };
    });
  },
  remove(id) {
    set((state) => ({ items: state.items.filter((toast) => toast.id !== id) }));
  },
}));

export interface NotifyOptions {
  tone?: ToastTone;
  action?: ToastAction;
  key?: string;
  duration?: number;
}

/** 全局操作反馈：导出、编译、复制等「已发生」的结果；不用于渲染中的状态。 */
export function notify(message: string, options: NotifyOptions = {}): void {
  useToastStore.getState().push({
    key: options.key ?? message,
    message,
    tone: options.tone ?? 'neutral',
    action: options.action,
    duration: options.duration ?? (options.action ? 6000 : 3200),
  });
}
