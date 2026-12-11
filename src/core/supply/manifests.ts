import type { DependencyRef, Ecosystem, SourceFile } from '../types';
import { basename } from '../utils/path';

const PACKAGE_SECTIONS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];

function lineAtIndex(content: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < content.length; i += 1) {
    if (content[i] === '\n') line += 1;
  }
  return line;
}

function findJsonKeyLine(content: string, name: string): number {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`"${escaped}"\\s*:`).exec(content);
  return match ? lineAtIndex(content, match.index) : 1;
}

function isRegistryVersion(version: string): boolean {
  const value = version.trim();
  if (!value) return false;
  return !/^(workspace|file|link|portal|git|https?|github|gitlab|bitbucket):/i.test(value);
}

function parseRequirementLine(raw: string): { name: string; version: string } | null {
  const line = raw.split('#')[0].trim();
  if (!line || line.startsWith('-')) return null;
  if (/^(https?|git\+|file:)/i.test(line)) return null;
  const match = /^([A-Za-z0-9][A-Za-z0-9._-]*)(?:\[[^\]]+\])?\s*(?:(==|>=|<=|~=|>|<)\s*([^;\s]+))?/.exec(line);
  if (!match) return null;
  const name = match[1];
  const version = match[2] && match[3] ? `${match[2]}${match[3]}` : '*';
  return { name, version };
}

function addDependency(
  target: Map<string, DependencyRef>,
  ecosystem: Ecosystem,
  name: string,
  version: string,
  manifestPath: string,
  line: number,
  section: string,
): void {
  const key = `${ecosystem}:${name.toLowerCase()}`;
  if (target.has(key)) return;
  target.set(key, { name, version, ecosystem, manifestPath, line, section });
}

function parsePackageJson(file: SourceFile, target: Map<string, DependencyRef>): void {
  let pkg: Record<string, unknown>;
  try {
    pkg = JSON.parse(file.content) as Record<string, unknown>;
  } catch {
    return;
  }
  for (const section of PACKAGE_SECTIONS) {
    const value = pkg[section];
    if (typeof value !== 'object' || value === null) continue;
    for (const [name, rawVersion] of Object.entries(value)) {
      if (typeof rawVersion !== 'string' || !isRegistryVersion(rawVersion)) continue;
      addDependency(
        target,
        'npm',
        name,
        rawVersion,
        file.path,
        findJsonKeyLine(file.content, name),
        section,
      );
    }
  }
}

function parseRequirementsTxt(file: SourceFile, target: Map<string, DependencyRef>): void {
  const lines = file.content.split(/\r?\n/);
  lines.forEach((line, index) => {
    const parsed = parseRequirementLine(line);
    if (!parsed) return;
    addDependency(target, 'PyPI', parsed.name, parsed.version, file.path, index + 1, 'requirements');
  });
}

function parsePyProject(file: SourceFile, target: Map<string, DependencyRef>): void {
  const content = file.content;
  for (const match of content.matchAll(/dependencies\s*=\s*\[([\s\S]*?)\]/g)) {
    const block = match[1] ?? '';
    const blockStart = (match.index ?? 0) + match[0].indexOf('[') + 1;
    for (const item of block.matchAll(/["']([^"']+)["']/g)) {
      const parsed = parseRequirementLine(item[1] ?? '');
      if (!parsed) continue;
      addDependency(
        target,
        'PyPI',
        parsed.name,
        parsed.version,
        file.path,
        lineAtIndex(content, blockStart + (item.index ?? 0)),
        'pyproject',
      );
    }
  }
}

function parseGoMod(file: SourceFile, target: Map<string, DependencyRef>): void {
  const lines = file.content.split(/\r?\n/);
  let inRequireBlock = false;
  lines.forEach((rawLine, index) => {
    const line = rawLine.split('//')[0].trim();
    if (!line) return;
    if (inRequireBlock) {
      if (line.startsWith(')')) {
        inRequireBlock = false;
        return;
      }
      const match = /^([A-Za-z0-9][A-Za-z0-9._/-]*)\s+(v[^\s]+)/.exec(line);
      if (match) addDependency(target, 'Go', match[1], match[2], file.path, index + 1, 'require');
      return;
    }
    if (/^require\s*\($/.test(line)) {
      inRequireBlock = true;
      return;
    }
    const single = /^require\s+([A-Za-z0-9][A-Za-z0-9._/-]*)\s+(v[^\s]+)/.exec(line);
    if (single) addDependency(target, 'Go', single[1], single[2], file.path, index + 1, 'require');
  });
}

/** 解析 package.json / requirements.txt / pyproject.toml / go.mod，输出去重后的声明依赖。 */
export function collectDependencies(files: SourceFile[]): DependencyRef[] {
  const target = new Map<string, DependencyRef>();
  for (const file of files) {
    const name = basename(file.path).toLowerCase();
    if (name === 'package.json') {
      parsePackageJson(file, target);
      continue;
    }
    if (name === 'requirements.txt' || /(^|\/)requirements[^/]*\.txt$/i.test(file.path)) {
      parseRequirementsTxt(file, target);
      continue;
    }
    if (name === 'pyproject.toml') {
      parsePyProject(file, target);
      continue;
    }
    if (name === 'go.mod') {
      parseGoMod(file, target);
    }
  }
  return [...target.values()].sort(
    (a, b) => a.manifestPath.localeCompare(b.manifestPath) || a.line - b.line || a.name.localeCompare(b.name),
  );
}

export function dependencyKey(ecosystem: Ecosystem, name: string): string {
  return `${ecosystem}:${name}`;
}

/** 把 \[^~>=<\] 范围收敛成可查询的具体版本；无法收敛时返回 undefined。 */
export function cleanVersion(rawVersion: string | undefined): string | undefined {
  if (!rawVersion) return undefined;
  let value = rawVersion.trim();
  value = value.replace(/^(==|>=|<=|~=|>|<|\^|~)\s*/, '');
  value = value.split(/\s+/)[0].replace(/^v/i, '');
  if (!value || /[*x]/i.test(value) || !/^\d/.test(value)) return undefined;
  return value;
}
