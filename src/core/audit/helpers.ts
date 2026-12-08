export interface LineMatch {
  line: number;
  column: number;
  text: string;
  match: RegExpExecArray;
}

export function splitLines(content: string): string[] {
  return content.split(/\r?\n/);
}

/** 逐行首个匹配，避免全局正则 lastIndex 污染。 */
export function findMatches(content: string, pattern: RegExp): LineMatch[] {
  const flags = pattern.flags.replace(/g/g, '');
  const linePattern = new RegExp(pattern.source, flags);
  const results: LineMatch[] = [];
  splitLines(content).forEach((text, index) => {
    const match = linePattern.exec(text);
    if (match) {
      results.push({ line: index + 1, column: match.index + 1, text, match });
    }
  });
  return results;
}

export function lineAtIndex(content: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < content.length; i += 1) {
    if (content[i] === '\n') line += 1;
  }
  return line;
}

export function textAtLine(content: string, line: number): string {
  return (splitLines(content)[line - 1] ?? '').trim();
}

export function shannonEntropy(value: string): number {
  if (!value) return 0;
  const counts = new Map<string, number>();
  for (const char of value) counts.set(char, (counts.get(char) ?? 0) + 1);
  let entropy = 0;
  for (const count of counts.values()) {
    const probability = count / value.length;
    entropy -= probability * Math.log2(probability);
  }
  return entropy;
}

export function maskSecret(value: string): string {
  if (value.length <= 8) return '****';
  return `${value.slice(0, 4)}****${value.slice(-4)}`;
}

export function redact(value: string, secret: string): string {
  return value.split(secret).join(maskSecret(secret));
}

export function isPlaceholderValue(value: string): boolean {
  const lower = value.toLowerCase();
  if (/^(x+|\*+|-+|_+|\.+|\?+|0+)$/.test(lower)) return true;
  if (/(example|sample|placeholder|dummy|fake|redacted|changeme|not[-_ ]?a[-_ ]?secret|your[-_ ]|replace[-_ ]|lorem)/i.test(lower)) {
    return true;
  }
  if (/(process\.env|import\.meta\.env|\$\{|<[^>]+>)/i.test(value)) return true;
  if (/^[a-z]+(?:[-_][a-z]+)+$/.test(lower) && shannonEntropy(value) < 3.2) return true;
  return false;
}

export function isTestPath(path: string): boolean {
  return (
    /(^|\/)(__tests__|tests?|specs?|e2e|stories|bench|benchmarks?|examples?)\//i.test(path) ||
    /\.(test|spec|stories)\.[a-z]+$/i.test(path) ||
    /(^|\/)(test|tests|spec|specs|bench|benchmark|benchmarks|example)\.[a-z0-9]+$/i.test(path) ||
    /\.(bench|benchmark)\.[a-z]+$/i.test(path) ||
    /\.test-d\.[a-z]+$/i.test(path) ||
    /(^|\/)fixtures?\//i.test(path)
  );
}

export function isSourceCodePath(path: string): boolean {
  return /\.(js|jsx|ts|tsx|mjs|cjs)$/i.test(path) && !isTestPath(path);
}

export function isClientSourcePath(path: string): boolean {
  if (!isSourceCodePath(path)) return false;
  if (/(^|\/)(scripts|server)\//i.test(path)) return false;
  if (/(^|\/)(pages|app)\/api\//i.test(path)) return false;
  if (/^api\//i.test(path)) return false;
  if (/\.config\.(js|ts|mjs|cjs)$/i.test(path)) return false;
  return true;
}

export function formatLineList(lines: number[], limit = 6): string {
  const unique = [...new Set(lines)].sort((a, b) => a - b);
  const shown = unique.slice(0, limit).map((line) => `L${line}`);
  if (unique.length > limit) shown.push(`等 ${unique.length} 处`);
  return shown.join('、');
}

export function containsEmoji(text: string): boolean {
  return /\p{Extended_Pictographic}/u.test(text);
}

export function maxPxValue(value: string): number {
  let max = 0;
  for (const match of value.matchAll(/(-?\d+(?:\.\d+)?)px/g)) {
    max = Math.max(max, Math.abs(Number(match[1])));
  }
  return max;
}
