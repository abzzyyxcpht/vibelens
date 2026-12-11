export interface TextMatch {
  score: number;
  /** 命中区间（UTF-16 下标，左闭右开），用于高亮匹配字符。 */
  ranges: [number, number][];
}

const SEPARATOR = /[\s/\\:._#[("'`,，。：、;；]/;

function isSeparator(char: string | undefined): boolean {
  return char === undefined || SEPARATOR.test(char);
}

/**
 * 命令面板的文本匹配：先找子串，再做跨字匹配。
 * 单个字符只做子串匹配，避免输入一个字母时出现大量无关结果。
 * 返回 null 表示不匹配；区间基于原始文本，可直接切片高亮。
 */
export function fuzzyMatch(query: string, text: string): TextMatch | null {
  const raw = query.trim();
  if (!raw) return { score: 0, ranges: [] };
  // 小写化可能改变个别字符的长度；此时退回大小写敏感匹配，保证区间与原文对齐。
  const lowerQuery = raw.toLowerCase();
  const lowerText = text.toLowerCase();
  const stable = lowerQuery.length === raw.length && lowerText.length === text.length;
  const needle = stable ? lowerQuery : raw;
  const hay = stable ? lowerText : text;

  const direct = hay.indexOf(needle);
  if (direct >= 0) {
    const boundary = direct === 0 || isSeparator(hay[direct - 1]);
    return {
      score: 100 + (boundary ? 20 : 0) - direct * 0.3 - hay.length * 0.05,
      ranges: [[direct, direct + needle.length]],
    };
  }
  if (needle.length < 2) return null;

  const ranges: [number, number][] = [];
  let cursor = 0;
  let previous = -2;
  let score = 40;
  for (const char of needle) {
    const at = hay.indexOf(char, cursor);
    if (at < 0) return null;
    if (at === previous + 1) score += 8;
    else score -= Math.min(12, (at - cursor) * 0.4);
    if (at === 0 || isSeparator(hay[at - 1])) score += 6;
    const last = ranges[ranges.length - 1];
    if (last && last[1] === at) last[1] = at + char.length;
    else ranges.push([at, at + char.length]);
    previous = at;
    cursor = at + char.length;
  }
  return { score: score - hay.length * 0.05, ranges };
}

/** 把文本与命中区间拆成「普通 / 命中」片段，供界面逐段渲染。 */
export function splitByRanges(text: string, ranges: [number, number][]): { text: string; hit: boolean }[] {
  const parts: { text: string; hit: boolean }[] = [];
  let cursor = 0;
  for (const [start, end] of ranges) {
    if (start > cursor) parts.push({ text: text.slice(cursor, start), hit: false });
    if (end > start) parts.push({ text: text.slice(start, end), hit: true });
    cursor = Math.max(cursor, end);
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor), hit: false });
  return parts;
}
