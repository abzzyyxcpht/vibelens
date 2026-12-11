/**
 * 快捷键的唯一来源：键位写法、匹配与展示都从这里取。
 * 键位写法：同一步内用 `+` 连接（Ctrl+K），多步和弦用空格分隔（G O）。
 */

export type ShortcutGroup = '导航' | '操作' | '风险列表' | '画布' | '通用';

export interface ShortcutDef {
  id: string;
  keys: string;
  label: string;
  group: ShortcutGroup;
  /** 仅在列出的视图内生效。 */
  views?: string[];
  /** 需要已接入项目。 */
  project?: boolean;
  /** 仅在未接入项目（落地页）时生效，避免随手替换掉正在分析的项目。 */
  landing?: boolean;
  /** list：只在对应列表获得焦点时由组件自己处理，不进全局监听。 */
  scope?: 'global' | 'list';
}

export const SHORTCUT_GROUPS: ShortcutGroup[] = ['导航', '操作', '风险列表', '画布', '通用'];

export const SHORTCUTS: ShortcutDef[] = [
  { id: 'go-overview', keys: 'G O', label: '前往总览', group: '导航', project: true },
  { id: 'go-architecture', keys: 'G A', label: '前往架构', group: '导航', project: true },
  { id: 'go-risks', keys: 'G R', label: '前往风险中心', group: '导航', project: true },
  { id: 'go-repair', keys: 'G P', label: '前往修复工作室', group: '导航', project: true },
  { id: 'go-timeline', keys: 'G T', label: '前往时间机器', group: '导航', project: true },
  { id: 'go-launch', keys: 'G L', label: '前往发射台', group: '导航', project: true },
  { id: 'compile', keys: 'C', label: '把已勾选的风险编译为契约', group: '操作', project: true },
  { id: 'sample-1', keys: '1', label: '载入样本 1', group: '操作', landing: true },
  { id: 'sample-2', keys: '2', label: '载入样本 2', group: '操作', landing: true },
  { id: 'sample-3', keys: '3', label: '载入样本 3', group: '操作', landing: true },
  { id: 'sample-4', keys: '4', label: '载入样本 4', group: '操作', landing: true },
  { id: 'risk-next', keys: 'J', label: '选中下一条风险', group: '风险列表', views: ['risks', 'architecture'], scope: 'list' },
  { id: 'risk-prev', keys: 'K', label: '选中上一条风险', group: '风险列表', views: ['risks', 'architecture'], scope: 'list' },
  { id: 'risk-toggle', keys: 'X', label: '勾选 / 取消当前风险', group: '风险列表', views: ['risks', 'architecture'], scope: 'list' },
  { id: 'risk-source', keys: 'Enter', label: '在源码显微镜中打开', group: '风险列表', views: ['risks', 'architecture'], scope: 'list' },
  { id: 'canvas-reset', keys: 'R', label: '重置画布缩放与平移', group: '画布', views: ['architecture'] },
  { id: 'canvas-fit-impact', keys: 'F', label: '适配到当前冲击波范围', group: '画布', views: ['architecture'] },
  { id: 'palette', keys: 'Ctrl+K', label: '命令面板', group: '通用' },
  { id: 'search', keys: 'Ctrl+F', label: '聚焦当前视图搜索框', group: '通用' },
  { id: 'theme', keys: 'T', label: '切换 Gallery / Darkroom', group: '通用' },
  { id: 'help', keys: '?', label: '快捷键总览', group: '通用' },
  { id: 'close', keys: 'Esc', label: '关闭浮层；没有浮层时清除选中', group: '通用' },
];

/** 非键盘的画布操作，只在总览里展示，不参与匹配。 */
export const POINTER_HINTS: { keys: string; label: string }[] = [
  { keys: 'Ctrl / ⌘ + 滚轮', label: '缩放画布，触控板可双指捏合' },
  { keys: '拖拽', label: '平移画布' },
  { keys: '双击', label: '分隔条复位宽度' },
];

const TOKEN_ALIASES: Record<string, string> = {
  control: 'ctrl',
  cmd: 'meta',
  '⌘': 'meta',
  option: 'alt',
  '⌥': 'alt',
  escape: 'escape',
};

function normalizeToken(token: string): string {
  const lower = token.toLowerCase();
  return TOKEN_ALIASES[lower] ?? lower;
}

export function parseKeys(keys: string): string[][] {
  return keys.trim().split(/\s+/).map((step) => step.split('+').map(normalizeToken));
}

export function stepCount(keys: string): number {
  return parseKeys(keys).length;
}

export interface KeyEventLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/** 把一次按键归一成 token 列表；单独按下修饰键时返回空数组。 */
export function eventTokens(event: KeyEventLike): string[] {
  const { key } = event;
  if (key === 'Control' || key === 'Shift' || key === 'Alt' || key === 'Meta') return [];
  const tokens: string[] = [];
  if (event.ctrlKey) tokens.push('ctrl');
  if (event.metaKey) tokens.push('meta');
  const printable = key.length === 1;
  // Shift+字母 与 Shift+符号（如 ?）不同：符号本身已经包含 Shift 信息。
  if (event.shiftKey && (!printable || /^[a-z]$/i.test(key))) tokens.push('shift');
  if (event.altKey) tokens.push('alt');
  tokens.push(key === 'Escape' ? 'escape' : key === 'Enter' ? 'enter' : key.toLowerCase());
  return tokens;
}

function tokenMatches(spec: string, actual: string): boolean {
  // 规格里的 Ctrl 同时接受 Ctrl 与 ⌘，与全局监听的约定一致。
  if (spec === 'ctrl' && actual === 'meta') return true;
  return spec === actual;
}

/** 判断一次按键是否命中某个键位的第 index 步。 */
export function stepMatches(keys: string, index: number, tokens: string[]): boolean {
  const step = parseKeys(keys)[index];
  if (!step || step.length !== tokens.length) return false;
  return step.every((spec, position) => tokenMatches(spec, tokens[position]));
}

export function shortcutById(id: string): ShortcutDef | undefined {
  return SHORTCUTS.find((shortcut) => shortcut.id === id);
}

export function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const platform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.platform ?? '';
  return /mac|iphone|ipad/i.test(platform);
}

/** 界面上展示的修饰键：Windows / Linux 用 Ctrl，macOS 用 ⌘。 */
export function modLabel(): string {
  return isMacPlatform() ? '⌘' : 'Ctrl';
}

export function formatKeyToken(token: string): string {
  const mac = isMacPlatform();
  const labels: Record<string, string> = {
    ctrl: modLabel(),
    meta: '⌘',
    shift: mac ? '⇧' : 'Shift',
    alt: mac ? '⌥' : 'Alt',
    escape: 'Esc',
    enter: 'Enter',
    ' ': 'Space',
  };
  return labels[token] ?? token.toUpperCase();
}

/** 把键位写法拆成用于渲染 `<kbd>` 的分组。 */
export function keyChips(keys: string): string[][] {
  return parseKeys(keys).map((step) => step.map(formatKeyToken));
}

export function formatKeys(keys: string): string {
  return keyChips(keys)
    .map((step) => step.join(macJoiner()))
    .join(' ');
}

function macJoiner(): string {
  return isMacPlatform() ? '' : '+';
}

/* ---------- 解析：把一次按键归到某条快捷键，纯函数，供全局监听与测试共用 ---------- */

export interface ShortcutContext {
  /** 已接入项目。 */
  project: boolean;
  /** 当前视图 id。 */
  view: string;
  /** 是否停在落地页（未接入项目）。 */
  landing: boolean;
}

export type ShortcutOutcome =
  /** 完整命中，可以执行。 */
  | { type: 'run'; shortcut: ShortcutDef }
  /** 两步和弦的第一步已按下，等待第二步。 */
  | { type: 'chord'; shortcut: ShortcutDef }
  | { type: 'none' };

function eligible(shortcut: ShortcutDef, context: ShortcutContext): boolean {
  if (shortcut.scope === 'list') return false;
  if (shortcut.project && !context.project) return false;
  if (shortcut.landing && !context.landing) return false;
  if (shortcut.views && !shortcut.views.includes(context.view)) return false;
  return true;
}

/** 和弦第一步的规范化写法（如 'g'、'ctrl+k'），等待态只记住它，不绑定到某一条快捷键。 */
export function chordPrefix(keys: string): string {
  return parseKeys(keys)[0].join('+');
}

/**
 * pendingPrefix 是上一次按键留下的和弦前缀（如已按下 G）。
 * 已有前缀时，在所有同前缀的和弦里找第二步：G 之后接 A、O、R、P、T、L 任一个都要能命中，
 * 不能在按下 G 时就绑定到注册表里的第一条。和弦优先于单步，保证 G T 进时间机器而不是切主题。
 */
export function resolveShortcut(
  shortcuts: ShortcutDef[],
  tokens: string[],
  pendingPrefix: string | null,
  context: ShortcutContext,
): ShortcutOutcome {
  const candidates = shortcuts.filter((shortcut) => eligible(shortcut, context));
  if (pendingPrefix) {
    const completed = candidates.find((shortcut) => {
      const steps = parseKeys(shortcut.keys);
      return steps.length > 1 && steps[0].join('+') === pendingPrefix && stepMatches(shortcut.keys, 1, tokens);
    });
    if (completed) return { type: 'run', shortcut: completed };
  }
  const single = candidates.find(
    (shortcut) => parseKeys(shortcut.keys).length === 1 && stepMatches(shortcut.keys, 0, tokens),
  );
  if (single) return { type: 'run', shortcut: single };
  const chord = candidates.find(
    (shortcut) => parseKeys(shortcut.keys).length > 1 && stepMatches(shortcut.keys, 0, tokens),
  );
  return chord ? { type: 'chord', shortcut: chord } : { type: 'none' };
}
