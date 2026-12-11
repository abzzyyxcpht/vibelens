import { notify } from '../state/toast';

/** 写入剪贴板；异步剪贴板接口不可用或被拒绝时，退回到隐藏文本框。 */
export async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    /* 继续尝试兼容路径 */
  }
  const previous = document.activeElement;
  const area = document.createElement('textarea');
  area.value = value;
  area.readOnly = true;
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  try {
    area.select();
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    area.remove();
    // 兼容路径会把焦点抢到临时文本框上，复制完还给原来的元素。
    if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
  }
}

/** 复制并给出结果反馈；用于右键菜单等没有就地状态的操作入口。 */
export async function copyWithFeedback(value: string, message: string): Promise<void> {
  const success = await copyText(value);
  if (success) notify(message, { tone: 'ok', key: 'copy' });
  else notify('无法写入剪贴板。请允许剪贴板权限后重试。', { tone: 'warn', key: 'clipboard-failed' });
}
