import type { SourceFile } from '../types';
import { basename, detectLanguage, normalizePath } from '../utils/path';

export const MAX_FILES = 400;
export const MAX_FILE_BYTES = 320 * 1024;
export const MAX_TOTAL_BYTES = 12 * 1024 * 1024;
export const MAX_ZIP_BYTES = 24 * 1024 * 1024;

const ALLOWED_EXTENSIONS = new Set([
  'js',
  'jsx',
  'ts',
  'tsx',
  'vue',
  'mjs',
  'cjs',
  'py',
  'go',
  'css',
  'scss',
  'html',
  'htm',
  'json',
  'rules',
  'sql',
  'txt',
  'toml',
]);

const IGNORED_DIRECTORIES = new Set([
  'node_modules',
  '.git',
  '.svn',
  '.hg',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.output',
  '.svelte-kit',
  'coverage',
  'vendor',
  '.venv',
  'venv',
  '__pycache__',
  '.cache',
  '.turbo',
]);

const IGNORED_FILES = new Set([
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lockb',
  'composer.lock',
  'cargo.lock',
  'poetry.lock',
  'go.sum',
]);

const SOURCE_ROOTS = new Set(['src', 'app', 'pages', 'components', 'lib', 'public', 'server', 'api']);

export interface RawFile {
  path: string;
  content: string;
}

export interface SkippedFile {
  path: string;
  reason: string;
}

export interface NormalizedFileSet {
  files: SourceFile[];
  skipped: SkippedFile[];
  diagnostics: string[];
  totalBytes: number;
}

export function isIgnoredPath(rawPath: string): boolean {
  const path = rawPath.replace(/\\/g, '/').toLowerCase();
  const segments = path.split('/').filter(Boolean);
  if (segments.some((segment) => IGNORED_DIRECTORIES.has(segment))) return true;
  const name = segments[segments.length - 1] ?? '';
  if (IGNORED_FILES.has(name)) return true;
  if (/\.(min|bundle)\.(js|css)$/.test(name)) return true;
  if (/\.map$/.test(name)) return true;
  if (/\.d\.ts$/.test(name)) return true;
  if (/(^|\/)(__tests__|tests?|specs?|e2e|bench|benchmarks?)\//i.test(path)) return true;
  if (/\.(test|spec|bench|benchmark)\.[a-z]+$/i.test(name)) return true;
  if (/_test\.go$/i.test(name)) return true;
  if (/\.test-d\.[a-z]+$/i.test(name)) return true;
  if (/(^|\/)(test|tests|spec|specs|bench|benchmark|benchmarks)\.[a-z0-9]+$/i.test(path)) return true;
  return false;
}

export function isAllowedPath(rawPath: string): boolean {
  const name = basename(rawPath).toLowerCase();
  if (name.startsWith('.env') || name === 'go.mod') return true;
  const dot = name.lastIndexOf('.');
  if (dot < 0) return false;
  return ALLOWED_EXTENSIONS.has(name.slice(dot + 1));
}

export function byteLength(content: string): number {
  return new TextEncoder().encode(content).length;
}

export function normalizeFileSet(rawFiles: RawFile[], options: { stripRoot?: boolean } = {}): NormalizedFileSet {
  const skipped: SkippedFile[] = [];
  const diagnostics: string[] = [];
  const normalized = rawFiles
    .map((file) => ({ path: normalizePath(file.path), content: file.content }))
    .filter((file) => file.path.length > 0);

  let rootToStrip = '';
  if (options.stripRoot && normalized.length > 1) {
    const first = normalized[0].path.split('/')[0];
    const shared = first && !SOURCE_ROOTS.has(first.toLowerCase()) && normalized.every((file) => file.path.startsWith(`${first}/`));
    if (shared) rootToStrip = `${first}/`;
  }

  const sorted = normalized
    .map((file) => ({
      path: rootToStrip && file.path.startsWith(rootToStrip) ? file.path.slice(rootToStrip.length) : file.path,
      content: file.content,
    }))
    .sort((a, b) => a.path.localeCompare(b.path));

  const seen = new Set<string>();
  const files: SourceFile[] = [];
  let totalBytes = 0;

  for (const file of sorted) {
    if (seen.has(file.path)) {
      skipped.push({ path: file.path, reason: '重复路径' });
      continue;
    }
    seen.add(file.path);

    if (isIgnoredPath(file.path)) {
      skipped.push({ path: file.path, reason: '依赖目录 / 构建产物 / 锁文件 / 测试夹具' });
      continue;
    }
    if (!isAllowedPath(file.path)) {
      skipped.push({ path: file.path, reason: '非源码类型' });
      continue;
    }
    if (file.content.includes('\u0000')) {
      skipped.push({ path: file.path, reason: '二进制内容' });
      continue;
    }
    const bytes = byteLength(file.content);
    if (bytes > MAX_FILE_BYTES) {
      skipped.push({ path: file.path, reason: `单文件超过 ${Math.round(MAX_FILE_BYTES / 1024)} KB` });
      continue;
    }
    if (files.length >= MAX_FILES) {
      skipped.push({ path: file.path, reason: `超过 ${MAX_FILES} 个文件上限` });
      continue;
    }
    if (totalBytes + bytes > MAX_TOTAL_BYTES) {
      skipped.push({ path: file.path, reason: `超过 ${Math.round(MAX_TOTAL_BYTES / 1024 / 1024)} MB 总量上限` });
      continue;
    }

    totalBytes += bytes;
    files.push({ path: file.path, content: file.content, bytes, language: detectLanguage(file.path) });
  }

  if (skipped.length > 0) {
    const reasons = new Map<string, number>();
    for (const item of skipped) reasons.set(item.reason, (reasons.get(item.reason) ?? 0) + 1);
    const summary = [...reasons.entries()].map(([reason, count]) => `${reason} ×${count}`).join('；');
    diagnostics.push(`已忽略 ${skipped.length} 个文件：${summary}`);
  }

  return { files, skipped, diagnostics, totalBytes };
}
