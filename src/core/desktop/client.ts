/** 桌面伴生桥：Web 端始终返回 null，调用方必须优雅降级。 */
export function getDesktop(): VibelensBridge | null {
  if (typeof window === 'undefined') return null;
  return window.vibelens?.isDesktop ? window.vibelens : null;
}

export function isDesktop(): boolean {
  return getDesktop() !== null;
}
