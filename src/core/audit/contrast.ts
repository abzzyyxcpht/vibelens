import type { CssDeclaration } from '../types';

export interface Rgb {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface ContrastHit {
  line: number;
  selector: string;
  foreground: string;
  background: string;
  ratio: number;
  threshold: number;
  largeText: boolean;
}

const NAMED: Record<string, string> = {
  black: '#000000',
  white: '#ffffff',
  red: '#ff0000',
  green: '#008000',
  blue: '#0000ff',
  gray: '#808080',
  grey: '#808080',
  silver: '#c0c0c0',
  navy: '#000080',
  maroon: '#800000',
  olive: '#808000',
  teal: '#008080',
  purple: '#800080',
  orange: '#ffa500',
  yellow: '#ffff00',
};

const COLOR_PATTERN = /#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|\b[a-z]+\b/gi;

function channel(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed.endsWith('%')) {
    const percent = Number(trimmed.slice(0, -1));
    return Number.isFinite(percent) ? Math.round((Math.min(100, Math.max(0, percent)) / 100) * 255) : null;
  }
  const number = Number(trimmed);
  if (!Number.isFinite(number)) return null;
  return Math.min(255, Math.max(0, Math.round(number)));
}

/** 解析 hex / rgb() / rgba() / 常用命名色；无法确定时返回 null，禁止猜测。 */
export function parseColor(value: string): Rgb | null {
  const trimmed = value.trim().toLowerCase();
  if (!trimmed || trimmed === 'transparent' || trimmed === 'inherit' || trimmed === 'currentcolor') return null;
  const hex = /#([0-9a-f]{3,8})\b/.exec(trimmed);
  if (hex) {
    const digits = hex[1];
    if (digits.length === 3 || digits.length === 4) {
      return {
        r: parseInt(digits[0] + digits[0], 16),
        g: parseInt(digits[1] + digits[1], 16),
        b: parseInt(digits[2] + digits[2], 16),
        a: digits.length === 4 ? parseInt(digits[3] + digits[3], 16) / 255 : 1,
      };
    }
    if (digits.length === 6 || digits.length === 8) {
      return {
        r: parseInt(digits.slice(0, 2), 16),
        g: parseInt(digits.slice(2, 4), 16),
        b: parseInt(digits.slice(4, 6), 16),
        a: digits.length === 8 ? parseInt(digits.slice(6, 8), 16) / 255 : 1,
      };
    }
    return null;
  }
  const rgb = /rgba?\(([^)]*)\)/.exec(trimmed);
  if (rgb) {
    const parts = rgb[1].split(/[,/\s]+/).filter(Boolean);
    if (parts.length < 3) return null;
    const r = channel(parts[0]);
    const g = channel(parts[1]);
    const b = channel(parts[2]);
    if (r === null || g === null || b === null) return null;
    let alpha = 1;
    if (parts[3] !== undefined) {
      const parsed = parts[3].endsWith('%') ? Number(parts[3].slice(0, -1)) / 100 : Number(parts[3]);
      if (Number.isFinite(parsed)) alpha = Math.min(1, Math.max(0, parsed));
    }
    return { r, g, b, a: alpha };
  }
  const named = NAMED[trimmed];
  return named ? parseColor(named) : null;
}

function toHex(color: Rgb): string {
  const hex = (value: number): string => Math.round(value).toString(16).padStart(2, '0');
  return `#${hex(color.r)}${hex(color.g)}${hex(color.b)}`;
}

function composite(color: Rgb, under: Rgb): Rgb {
  if (color.a >= 1) return color;
  return {
    r: color.r * color.a + under.r * (1 - color.a),
    g: color.g * color.a + under.g * (1 - color.a),
    b: color.b * color.a + under.b * (1 - color.a),
    a: 1,
  };
}

function linear(value: number): number {
  const channelValue = value / 255;
  return channelValue <= 0.04045 ? channelValue / 12.92 : ((channelValue + 0.055) / 1.055) ** 2.4;
}

/** WCAG 2.2 相对亮度。 */
export function relativeLuminance(color: Rgb): number {
  return 0.2126 * linear(color.r) + 0.7152 * linear(color.g) + 0.0722 * linear(color.b);
}

/** WCAG 2.2 对比度比值，保留两位小数。 */
export function contrastRatio(foreground: Rgb, background: Rgb): number {
  const base = composite(background, { r: 255, g: 255, b: 255, a: 1 });
  const text = composite(foreground, base);
  const light = Math.max(relativeLuminance(text), relativeLuminance(base));
  const dark = Math.min(relativeLuminance(text), relativeLuminance(base));
  return Math.round(((light + 0.05) / (dark + 0.05)) * 100) / 100;
}

function resolveVariables(value: string, variables: Record<string, string>, depth = 0): string {
  if (!value.includes('var(') || depth > 4) return value;
  return value.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^)]*))?\)/g, (_match, name: string, fallback?: string) => {
    const resolved = variables[name] ?? fallback ?? '';
    return resolved ? resolveVariables(resolved, variables, depth + 1) : '';
  });
}

function cssVariablesOf(declarations: CssDeclaration[]): Record<string, string> {
  const variables: Record<string, string> = {};
  for (const declaration of declarations) {
    if (declaration.property.startsWith('--')) variables[declaration.property.trim()] = declaration.value.trim();
  }
  return variables;
}

function backgroundOf(
  declarations: CssDeclaration[],
  variables: Record<string, string>,
): { color: Rgb; label: string } {
  const backgrounds = declarations
    .filter((item) => item.property === 'background-color' || item.property === 'background')
    .map((item) => {
      const resolved = resolveVariables(item.value, variables);
      const first = COLOR_PATTERN.exec(resolved);
      COLOR_PATTERN.lastIndex = 0;
      const raw = first ? first[0] : resolved;
      const parsed = parseColor(raw);
      return parsed ? { item, parsed, label: resolved.trim() } : null;
    })
    .filter((entry): entry is { item: CssDeclaration; parsed: Rgb; label: string } => entry !== null);

  const pageLevel = backgrounds.find((entry) =>
    /(^|,|\s)(html|body|:root|#root|#app|\.app-shell)\b/i.test(entry.item.selector),
  );
  const chosen = pageLevel ?? backgrounds[0];
  if (chosen && chosen.parsed.a >= 1) return { color: chosen.parsed, label: chosen.item.value.trim() };
  return { color: { r: 255, g: 255, b: 255, a: 1 }, label: '#ffffff' };
}

function fontSizeOf(declarations: CssDeclaration[], selector: string): number {
  const declaration = declarations
    .filter((item) => item.selector === selector && item.property === 'font-size')
    .map((item) => Number(/(\d+(?:\.\d+)?)px/.exec(item.value)?.[1] ?? 0))
    .find((value) => value > 0);
  return declaration ?? 16;
}

function fontWeightOf(declarations: CssDeclaration[], selector: string): number {
  const declaration = declarations
    .filter((item) => item.selector === selector && item.property === 'font-weight')
    .map((item) => Number(item.value))
    .find((value) => Number.isFinite(value));
  return declaration ?? 400;
}

/** 按 WCAG 2.2 AA 真算文本对比度：正文 4.5:1，大字号 3:1。 */
export function evaluateContrast(
  declarations: CssDeclaration[],
  projectVariables: Record<string, string> = {},
): ContrastHit[] {
  if (declarations.length === 0) return [];
  const variables = { ...projectVariables, ...cssVariablesOf(declarations) };
  const pageBackground = backgroundOf(declarations, variables);
  const backgroundBySelector = new Map<string, Rgb>();
  const hits: ContrastHit[] = [];
  const seen = new Set<string>();

  const backgroundFor = (selector: string): Rgb => {
    const cached = backgroundBySelector.get(selector);
    if (cached) return cached;
    const own = declarations
      .filter(
        (item) =>
          item.selector === selector && (item.property === 'background-color' || item.property === 'background'),
      )
      .map((item) => {
        const resolved = resolveVariables(item.value, variables);
        const first = COLOR_PATTERN.exec(resolved);
        COLOR_PATTERN.lastIndex = 0;
        return parseColor(first ? first[0] : resolved);
      })
      .filter((color): color is Rgb => color !== null);
    const chosen = own.length > 0 ? own[own.length - 1] : pageBackground.color;
    const flattened = composite(chosen, pageBackground.color);
    backgroundBySelector.set(selector, flattened);
    return flattened;
  };

  for (const declaration of declarations) {
    if (declaration.property !== 'color') continue;
    const foreground = parseColor(resolveVariables(declaration.value, variables));
    if (!foreground) continue;
    const size = fontSizeOf(declarations, declaration.selector);
    const weight = fontWeightOf(declarations, declaration.selector);
    const largeText = size >= 24 || (size >= 18.66 && weight >= 700);
    const threshold = largeText ? 3 : 4.5;
    const background = backgroundFor(declaration.selector);
    const ratio = contrastRatio(foreground, background);
    if (ratio >= threshold) continue;
    const key = `${declaration.selector}:${declaration.line}`;
    if (seen.has(key)) continue;
    seen.add(key);
    hits.push({
      line: declaration.line,
      selector: declaration.selector,
      foreground: toHex(foreground),
      background: toHex(background),
      ratio,
      threshold,
      largeText,
    });
  }

  return hits.sort((a, b) => a.line - b.line || a.selector.localeCompare(b.selector));
}
