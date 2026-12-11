import { RESOLVE_SUFFIXES, dirname, extractPackageName, joinPath, normalizePath, stripQuery } from '../utils/path';
import { aliasCandidates, type PathAliasConfig } from './aliases';
import { isPythonStdlib } from './pythonStdlib';

export interface Resolution {
  path: string | null;
  packageName: string | null;
  /** 明确识别为语言标准库或外部 URL（不应计入未解析导入）。 */
  stdlib?: boolean;
}

export interface ResolveOptions {
  aliases?: PathAliasConfig;
  /** Python 项目的包根目录候选，由建图阶段一次性计算。 */
  pythonRoots?: string[];
  /** Go 模块前缀（来自 go.mod 的 module 声明）与项目内包目录索引。 */
  goModule?: string;
  /** 已声明的 Go 第三方模块名（按长度降序），用于把子包导入收敛到根模块。 */
  goDeclaredModules?: string[];
}

const INDEX_FILES = ['index.ts', 'index.tsx', 'index.js', 'index.jsx', 'index.mjs', 'index.cjs', 'index.json', '__init__.py'];

function tryFile(base: string, fileSet: Set<string>): string | null {
  const normalized = normalizePath(base);
  for (const suffix of RESOLVE_SUFFIXES) {
    const candidate = normalizePath(`${normalized}${suffix}`);
    if (fileSet.has(candidate)) return candidate;
  }
  for (const indexFile of INDEX_FILES) {
    const candidate = normalizePath(`${normalized}/${indexFile}`);
    if (fileSet.has(candidate)) return candidate;
  }
  return null;
}

function tryPythonModule(specifier: string, fileSet: Set<string>, roots: string[]): string | null {
  const modulePath = specifier.replace(/\./g, '/');
  const candidates = new Set<string>([modulePath]);
  for (const root of roots) {
    candidates.add(root ? `${root}/${modulePath}` : modulePath);
  }
  for (const candidate of candidates) {
    const hit = tryFile(candidate, fileSet);
    if (hit) return hit;
  }
  return null;
}

function tryGoLocalPackage(relDir: string, fileSet: Set<string>): string | null {
  const dir = normalizePath(relDir);
  const direct = tryFile(dir, fileSet);
  if (direct) return direct;
  const prefix = dir ? `${dir}/` : '';
  const members = [...fileSet]
    .filter((file) => {
      if (!file.endsWith('.go')) return false;
      if (!prefix) return !file.includes('/');
      if (!file.startsWith(prefix)) return false;
      return !file.slice(prefix.length).includes('/');
    })
    .sort();
  if (members.length === 0) return null;
  const leaf = dir.split('/').pop();
  const matching = leaf ? members.find((file) => file.endsWith(`/${leaf}.go`) || file === `${leaf}.go`) : undefined;
  return matching ?? members[0];
}

function resolveGoImport(specifier: string, fileSet: Set<string>, options: ResolveOptions): Resolution {
  const mod = options.goModule;
  if (mod && (specifier === mod || specifier.startsWith(`${mod}/`))) {
    const rel = specifier === mod ? '' : specifier.slice(mod.length + 1);
    const hit = tryGoLocalPackage(rel, fileSet);
    if (hit) return { path: hit, packageName: null };
  }
  const firstSegment = specifier.split('/')[0] ?? '';
  // Go 标准库的第一段路径不含域名点号（如 fmt、net/http、crypto/tls）。
  if (!firstSegment.includes('.')) return { path: null, packageName: null, stdlib: true };
  for (const declared of options.goDeclaredModules ?? []) {
    if (specifier === declared || specifier.startsWith(`${declared}/`)) {
      return { path: null, packageName: declared };
    }
  }
  const parts = specifier.split('/');
  const moduleName = parts.length >= 3 ? parts.slice(0, 3).join('/') : specifier;
  return { path: null, packageName: moduleName };
}

/** 真实模块解析：相对路径、tsconfig paths 别名、@/ 与 ~/ 别名、绝对路径、Python / Go 模块、裸包名。 */
export function resolveSpecifier(
  importer: string,
  rawSpecifier: string,
  fileSet: Set<string>,
  options: ResolveOptions = {},
): Resolution {
  const specifier = stripQuery(rawSpecifier.trim());
  if (!specifier) return { path: null, packageName: null };
  if (/^(https?:)?\/\//i.test(specifier) || specifier.startsWith('data:')) {
    return { path: null, packageName: null, stdlib: true };
  }

  const relative = specifier.startsWith('./') || specifier.startsWith('../') || specifier === '.' || specifier === '..';

  if (options.goModule !== undefined && !relative) {
    return resolveGoImport(specifier, fileSet, options);
  }

  if (options.pythonRoots && !relative && !specifier.startsWith('/')) {
    const hit = tryPythonModule(specifier, fileSet, options.pythonRoots);
    if (hit) return { path: hit, packageName: null };
    if (isPythonStdlib(specifier)) return { path: null, packageName: null, stdlib: true };
    return { path: null, packageName: extractPackageName(specifier.replace(/\./g, '/')) };
  }

  const bases: string[] = [];
  if (specifier.startsWith('@/')) {
    const rest = specifier.slice(2);
    bases.push(`src/${rest}`, rest);
  } else if (specifier.startsWith('~/')) {
    const rest = specifier.slice(2);
    bases.push(`src/${rest}`, rest);
  } else if (specifier.startsWith('/')) {
    bases.push(specifier.slice(1));
  } else if (relative) {
    bases.push(joinPath(dirname(importer), specifier));
  } else {
    if (options.aliases) {
      for (const candidate of aliasCandidates(specifier, options.aliases)) {
        const hit = tryFile(candidate.base, fileSet);
        if (hit) return { path: hit, packageName: null };
      }
    }
    if (specifier.startsWith('src/')) {
      bases.push(specifier);
    } else {
      for (const baseUrl of options.aliases?.baseUrls ?? []) {
        const hit = tryFile(joinPath(baseUrl, specifier), fileSet);
        if (hit) return { path: hit, packageName: null };
      }
      return { path: null, packageName: extractPackageName(specifier) };
    }
  }

  for (const base of bases) {
    const hit = tryFile(base, fileSet);
    if (hit) return { path: hit, packageName: null };
  }
  return { path: null, packageName: null };
}
