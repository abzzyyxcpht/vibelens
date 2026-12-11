import { fuzzyMatch } from './match';

export interface SearchableCommand {
  label: string;
  group: string;
  keywords: string;
}

export function searchCommands<T extends SearchableCommand>(entries: T[], query: string, group: string): T[] {
  const scoped = group ? entries.filter((item) => item.group === group) : entries;
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return scoped;
  const ranked: { item: T; score: number }[] = [];
  for (const item of scoped) {
    let score = 0;
    let matched = true;
    for (const term of terms) {
      const label = fuzzyMatch(term, item.label);
      const extra = item.keywords.toLowerCase().includes(term) || item.group.includes(term);
      if (!label && !extra) {
        matched = false;
        break;
      }
      score += Math.max(label?.score ?? 0, extra ? 55 : 0);
      if (item.label.toLowerCase() === term) score += 100;
    }
    if (matched) ranked.push({ item, score });
  }
  return ranked.sort((a, b) => b.score - a.score).map(({ item }) => item);
}
