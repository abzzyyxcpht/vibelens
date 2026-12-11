import type { FileLanguage } from '../types';

const CODE_EXTENSIONS: Record<string, FileLanguage> = {
  js: 'js',
  mjs: 'js',
  cjs: 'js',
  jsx: 'jsx',
  ts: 'ts',
  mts: 'ts',
  cts: 'ts',
  tsx: 'tsx',
  vue: 'vue',
  py: 'python',
  go: 'go',
  css: 'css',
  scss: 'css',
  html: 'html',
  htm: 'html',
  json: 'json',
  md: 'markdown',
  markdown: 'markdown',
  rules: 'rules',
  sql: 'sql',
};

export const RESOLVE_SUFFIXES = [
  '',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.vue',
  '.py',
  '.go',
  '.css',
  '.scss',
  '.json',
];

export function normalizePath(raw: string): string {
  const unified = raw.replace(/\\/g, '/').replace(/^\.\//, '');
  const parts: string[] = [];
  for (const segment of unified.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      parts.pop();
      continue;
    }
    parts.push(segment);
  }
  return parts.join('/');
}

export function dirname(path: string): string {
  const index = path.lastIndexOf('/');
  return index < 0 ? '' : path.slice(0, index);
}

export function basename(path: string): string {
  const index = path.lastIndexOf('/');
  return index < 0 ? path : path.slice(index + 1);
}

export function joinPath(base: string, relative: string): string {
  return normalizePath(base ? `${base}/${relative}` : relative);
}

export function detectLanguage(path: string): FileLanguage {
  const lower = path.toLowerCase();
  const name = basename(lower);
  if (name.startsWith('.env')) return 'other';
  const dot = name.lastIndexOf('.');
  if (dot < 0) return 'other';
  return CODE_EXTENSIONS[name.slice(dot + 1)] ?? 'other';
}

export function stripQuery(specifier: string): string {
  return specifier.split('?')[0].split('#')[0];
}

export function extractPackageName(specifier: string): string {
  const clean = stripQuery(specifier).trim();
  if (clean.startsWith('@')) {
    const parts = clean.split('/');
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : clean;
  }
  return clean.split('/')[0];
}

export function stripCommonRoot(paths: string[]): string {
  if (paths.length === 0) return '';
  const first = paths[0].split('/')[0];
  if (!first) return '';
  return paths.every((path) => path.startsWith(`${first}/`)) ? first : '';
}

export function isIndexPath(path: string): boolean {
  return /(^|\/)index\.(html?|tsx?|jsx?|mjs|cjs)$/i.test(path);
}

export function isEntryPath(path: string): boolean {
  return (
    /(^|\/)index\.html?$/i.test(path) ||
    /(^|\/)src\/main\.(tsx?|jsx?|mjs|cjs)$/i.test(path) ||
    /(^|\/)src\/index\.(tsx?|jsx?|mjs|cjs)$/i.test(path) ||
    /(^|\/)(main|app|server|wsgi|asgi)\.py$/i.test(path) ||
    /(^|\/)(main|server|app)\.go$/i.test(path)
  );
}

export function isConfigPath(path: string): boolean {
  const name = basename(path);
  return (
    name === 'package.json' ||
    name === 'go.mod' ||
    /^tsconfig.*\.json$/i.test(name) ||
    /^vite\.config\./i.test(name) ||
    /^webpack\.config\./i.test(name) ||
    /^next\.config\./i.test(name) ||
    name === 'index.html'
  );
}

export function truncateMiddle(value: string, limit: number): string {
  if (value.length <= limit) return value;
  const head = Math.ceil((limit - 1) / 2);
  const tail = Math.floor((limit - 1) / 2);
  return `${value.slice(0, head)}…${value.slice(value.length - tail)}`;
}
