import type { ArchitectureGraph, FileLanguage, Finding } from '../core/types';

export interface FileBranch {
  name: string;
  path: string;
  folders: FileBranch[];
  files: string[];
}

export function makeFileTree(paths: string[], query: string): FileBranch {
  const root: FileBranch = { name: '', path: '', folders: [], files: [] };
  const folders = new Map([['', root]]);
  const needle = query.trim().toLowerCase();
  for (const path of [...paths].sort()) {
    if (!path.toLowerCase().includes(needle)) continue;
    const parts = path.split('/');
    let parent = root;
    for (const name of parts.slice(0, -1)) {
      const full = parent.path ? parent.path + '/' + name : name;
      let folder = folders.get(full);
      if (!folder) {
        folder = { name, path: full, folders: [], files: [] };
        folders.set(full, folder);
        parent.folders.push(folder);
      }
      parent = folder;
    }
    parent.files.push(path);
  }
  return root;
}

export const SOURCE_PAGE_LINES = 120;

export function linePage(line: number, count: number) {
  const current = Math.max(1, Math.min(count, line));
  const start = Math.floor((current - 1) / SOURCE_PAGE_LINES) * SOURCE_PAGE_LINES + 1;
  return { start, end: Math.min(start + SOURCE_PAGE_LINES - 1, count) };
}

export function findSourceLines(lines: string[], query: string): number[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  if (/^:\d+$/.test(needle)) {
    const line = Number(needle.slice(1));
    return line > 0 && line <= lines.length ? [line] : [];
  }
  const result: number[] = [];
  lines.forEach((line, index) => {
    if (line.toLowerCase().includes(needle)) result.push(index + 1);
  });
  return result;
}

export function directFileLinks(graph: ArchitectureGraph, path: string) {
  const id = 'file:' + path;
  const links: { path: string; direction: 'importer' | 'dependency'; line: number }[] = [];
  for (const edge of graph.edges) {
    if (edge.to === id && edge.from.startsWith('file:')) {
      links.push({ path: edge.from.slice(5), direction: 'importer', line: edge.line });
    } else if (edge.from === id && edge.to.startsWith('file:')) {
      links.push({ path: edge.to.slice(5), direction: 'dependency', line: edge.line });
    }
  }
  return links;
}

export function groupRiskFiles<T extends { finding: Finding }>(items: T[]) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(item.finding.file);
    if (group) group.push(item);
    else groups.set(item.finding.file, [item]);
  }
  return [...groups];
}

const keywords = new Set(
  'import from export default const let var return try catch finally async await if else for while switch case break new class interface type function extends implements public private static this null undefined true false def self in as and or not None True False with raise yield package func struct go defer chan range select nil map select insert into update delete create table policy using on for to check'.split(
    ' ',
  ),
);
const tokenPattern =
  /(\/\/.*$|\/\*.*?\*\/|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`|[A-Za-z_$][\w$]*|\b\d+(?:\.\d+)?\b)/g;

/** Lightweight display-only tokens. The reader always renders literal React text nodes. */
export function sourceTokens(text: string, language: FileLanguage) {
  if (text.length > 4000 || ['other', 'markdown', 'rules'].includes(language))
    return [{ text, kind: '' }];
  const parts: { text: string; kind: string }[] = [];
  let start = 0;
  for (const match of text.matchAll(tokenPattern)) {
    const value = match[0];
    let kind = '';
    if (/^['"`]/.test(value)) kind = 'string';
    else if (value.startsWith('//') || value.startsWith('/*')) kind = 'comment';
    else if (/^\d/.test(value)) kind = 'number';
    else if (keywords.has(language === 'sql' ? value.toLowerCase() : value)) kind = 'keyword';
    if (!kind) continue;
    if (match.index > start) parts.push({ text: text.slice(start, match.index), kind: '' });
    parts.push({ text: value, kind });
    start = match.index + value.length;
  }
  if (start < text.length) parts.push({ text: text.slice(start), kind: '' });
  return parts;
}
