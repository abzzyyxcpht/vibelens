import { ruleRegistry } from '../registry';
import type {
  AuditResult,
  Finding,
  FindingCategory,
  ParsedFile,
  ProjectFacts,
  Severity,
  SourceFile,
} from '../types';
import { basename, extractPackageName, stripQuery } from '../utils/path';
import { isTestPath, textAtLine } from './helpers';
import { ensureRulesRegistered } from './rules';

const SEVERITY_RANK: Record<Severity, number> = { blocker: 0, warning: 1, missing: 2 };
const CATEGORY_KEYS: FindingCategory[] = [
  'secret',
  'permission',
  'xss',
  'deploy',
  'hollow',
  'visual',
  'dependency',
  'logic',
];

function isLocalSpecifier(specifier: string): boolean {
  return (
    specifier.startsWith('.') ||
    specifier.startsWith('/') ||
    specifier.startsWith('@/') ||
    specifier.startsWith('~/') ||
    specifier.startsWith('src/') ||
    /^https?:/i.test(specifier) ||
    specifier.startsWith('data:')
  );
}

export function buildProjectFacts(files: SourceFile[], parsedFiles: ParsedFile[]): ProjectFacts {
  const dependencyNames = new Set<string>();
  const importedPackages = new Set<string>();
  const contentByPath = new Map(files.map((file) => [file.path, file.content]));
  const parsedByPath = new Map(parsedFiles.map((parsed) => [parsed.path, parsed]));

  for (const file of files) {
    if (basename(file.path) !== 'package.json') continue;
    try {
      const pkg = JSON.parse(file.content) as Record<string, unknown>;
      for (const section of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
        const value = pkg[section];
        if (typeof value === 'object' && value !== null) {
          for (const name of Object.keys(value)) dependencyNames.add(name);
        }
      }
    } catch {
      /* 非法 package.json 不阻断审计 */
    }
  }

  for (const parsed of parsedFiles) {
    for (const item of parsed.imports) {
      const specifier = stripQuery(item.specifier.trim());
      if (!specifier || isLocalSpecifier(specifier)) continue;
      importedPackages.add(extractPackageName(specifier));
    }
  }

  const entryHtml = files
    .filter((file) => /(^|\/)index\.html?$/i.test(file.path))
    .sort((a, b) => a.path.split('/').length - b.path.split('/').length || a.path.localeCompare(b.path))[0];

  return {
    allPaths: files.map((file) => file.path),
    parsedByPath,
    contentByPath,
    dependencyNames,
    importedPackages,
    entryHtmlPath: entryHtml?.path ?? null,
    hasViteConfig: files.some((file) => /(^|\/)vite\.config\.[a-z]+$/i.test(file.path)),
  };
}

export interface AuditOptions {
  /** 预设规则集：只运行列出的规则 ID；未提供时运行全部已注册规则。 */
  ruleIds?: string[];
}

export function runAudit(
  files: SourceFile[],
  parsedFiles: ParsedFile[],
  options: AuditOptions = {},
): AuditResult {
  ensureRulesRegistered();
  const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const facts = buildProjectFacts(files, parsedFiles);
  const allowed = options.ruleIds ? new Set(options.ruleIds) : null;
  const rules = ruleRegistry
    .list()
    .filter((rule) => !allowed || allowed.has(rule.id))
    .sort((a, b) => a.id.localeCompare(b.id));
  const findings: Finding[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  const parsedByPath = new Map(parsedFiles.map((parsed) => [parsed.path, parsed]));

  for (const file of files) {
    if (isTestPath(file.path)) continue;
    const parsed = parsedByPath.get(file.path) ?? null;
    for (const rule of rules) {
      let applies = false;
      for (const pattern of rule.filePatterns) {
        pattern.lastIndex = 0;
        applies = pattern.test(file.path);
        pattern.lastIndex = 0;
        if (applies) break;
      }
      if (!applies) continue;

      let hits;
      try {
        hits = rule.run({ file, parsed, facts });
      } catch (error) {
        const message = error instanceof Error ? error.message : '未知规则错误';
        errors.push(`${rule.id} @ ${file.path}: ${message}`);
        continue;
      }

      for (const hit of hits) {
        const line = Math.max(1, Math.round(hit.line));
        const key = `${rule.id}\u0000${file.path}\u0000${line}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const excerpt = (hit.excerpt || textAtLine(file.content, line)).trim().slice(0, 200);
        const scope = hit.literal
          ? { kind: 'literal' as const, literal: hit.literal }
          : hit.symbols && hit.symbols.length > 0
            ? { kind: 'symbol' as const, symbols: [...new Set(hit.symbols)].sort() }
            : hit.relatedFiles && hit.relatedFiles.length > 0
              ? { kind: 'config' as const, relatedFiles: [...new Set(hit.relatedFiles)].sort() }
              : { kind: 'file' as const };

        findings.push({
          id: '',
          ruleId: rule.id,
          category: rule.category,
          cwe: rule.cwe,
          severity: rule.severity,
          confidence: hit.confidence ?? rule.confidence,
          title: rule.title,
          detail: hit.detail,
          file: file.path,
          line,
          column: Math.max(1, Math.round(hit.column ?? 1)),
          excerpt,
          suggestion: hit.suggestion,
          scope,
          origin: 'static',
        });
      }
    }
  }

  findings.sort(
    (a, b) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
      a.file.localeCompare(b.file) ||
      a.line - b.line ||
      a.ruleId.localeCompare(b.ruleId),
  );

  const ordinal = new Map<string, number>();
  for (const finding of findings) {
    const key = `${finding.ruleId}:${finding.file}:${finding.line}`;
    const next = (ordinal.get(key) ?? 0) + 1;
    ordinal.set(key, next);
    finding.id = `${key}:${next}`;
  }

  const bySeverity: Record<Severity, number> = { blocker: 0, warning: 0, missing: 0 };
  const byCategory = Object.fromEntries(CATEGORY_KEYS.map((key) => [key, 0])) as Record<FindingCategory, number>;
  for (const finding of findings) {
    bySeverity[finding.severity] += 1;
    byCategory[finding.category] += 1;
  }

  const finished = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    findings,
    errors,
    stats: {
      scannedFiles: files.length,
      ruleCount: rules.length,
      durationMs: Math.max(0, Math.round(finished - started)),
      bySeverity,
      byCategory,
    },
  };
}
