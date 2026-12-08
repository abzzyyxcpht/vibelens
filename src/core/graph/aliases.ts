import type { SourceFile } from '../types';
import { basename, dirname, joinPath, normalizePath } from '../utils/path';

export interface PathAlias {
  pattern: string;
  targets: string[];
  base: string;
  source: string;
}

export interface PathAliasConfig {
  baseUrls: string[];
  aliases: PathAlias[];
  sources: string[];
}

function stripJsonComments(input: string): string {
  let result = '';
  let inString = false;
  let quote = '';
  let inLineComment = false;
  let inBlockComment = false;

  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    const next = input[index + 1];

    if (inLineComment) {
      if (char === '\n') {
        inLineComment = false;
        result += char;
      } else {
        result += ' ';
      }
      continue;
    }
    if (inBlockComment) {
      if (char === '*' && next === '/') {
        inBlockComment = false;
        result += '  ';
        index += 1;
      } else {
        result += char === '\n' ? '\n' : ' ';
      }
      continue;
    }
    if (inString) {
      result += char;
      if (char === '\\') {
        result += next ?? '';
        index += 1;
        continue;
      }
      if (char === quote) inString = false;
      continue;
    }
    if (char === '"' || char === "'") {
      inString = true;
      quote = char;
      result += char;
      continue;
    }
    if (char === '/' && next === '/') {
      inLineComment = true;
      result += '  ';
      index += 1;
      continue;
    }
    if (char === '/' && next === '*') {
      inBlockComment = true;
      result += '  ';
      index += 1;
      continue;
    }
    result += char;
  }

  return result.replace(/,(\s*[}\]])/g, '$1');
}

function readJsonc(content: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(stripJsonComments(content)) as unknown;
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function aliasDepth(path: string): number {
  return path.split('/').length;
}

/** 读取 tsconfig / jsconfig 的 baseUrl 与 paths；容忍注释、尾随逗号与非法条目。 */
export function collectPathAliases(files: SourceFile[]): PathAliasConfig {
  const configs = files
    .filter((file) => /^(tsconfig[^/]*|jsconfig)\.json$/i.test(basename(file.path)))
    .sort((a, b) => aliasDepth(a.path) - aliasDepth(b.path) || a.path.localeCompare(b.path));

  const baseUrls: string[] = [];
  const aliases: PathAlias[] = [];
  const sources: string[] = [];
  const seenAlias = new Set<string>();

  for (const file of configs) {
    const json = readJsonc(file.content);
    if (!json) continue;
    const compilerOptions = json.compilerOptions;
    if (typeof compilerOptions !== 'object' || compilerOptions === null) continue;
    const options = compilerOptions as Record<string, unknown>;
    const configDir = dirname(file.path);
    const baseUrlValue = typeof options.baseUrl === 'string' ? options.baseUrl : '';
    const base = normalizePath(joinPath(configDir, baseUrlValue || '.'));
    if (baseUrlValue) baseUrls.push(base);
    sources.push(file.path);

    const paths = options.paths;
    if (typeof paths !== 'object' || paths === null) continue;
    for (const [pattern, value] of Object.entries(paths as Record<string, unknown>)) {
      if (!Array.isArray(value)) continue;
      const targets = value.filter((item): item is string => typeof item === 'string' && item.length > 0);
      if (targets.length === 0) continue;
      const key = `${pattern}\u0000${base}`;
      if (seenAlias.has(key)) continue;
      seenAlias.add(key);
      aliases.push({ pattern, targets, base, source: file.path });
    }
  }

  aliases.sort((a, b) => b.pattern.length - a.pattern.length || a.pattern.localeCompare(b.pattern));
  return { baseUrls: [...new Set(baseUrls)].sort(), aliases, sources };
}

export interface AliasCandidate {
  base: string;
  file: string;
}

/** 把 specifier 代入 paths 模式，返回按确定性排序的候选基础路径。 */
export function aliasCandidates(specifier: string, config: PathAliasConfig): AliasCandidate[] {
  const candidates: AliasCandidate[] = [];
  for (const alias of config.aliases) {
    const star = alias.pattern.indexOf('*');
    let middle = '';
    if (star < 0) {
      if (specifier !== alias.pattern) continue;
    } else {
      const prefix = alias.pattern.slice(0, star);
      const suffix = alias.pattern.slice(star + 1);
      if (!specifier.startsWith(prefix) || !specifier.endsWith(suffix)) continue;
      if (specifier.length < prefix.length + suffix.length) continue;
      middle = specifier.slice(prefix.length, specifier.length - suffix.length);
    }
    for (const target of alias.targets) {
      candidates.push({ base: normalizePath(joinPath(alias.base, target.replace('*', middle))), file: alias.source });
    }
  }
  return candidates;
}
