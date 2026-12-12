import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { analyzeSync } from '../src/core/analyze';
import { computeHealthSnapshot } from '../src/core/health/metrics';
import { collectParseCoverage } from '../src/core/health/parseCoverage';
import { normalizeFileSet } from '../src/core/ingest/fileFilter';
import type { Finding, Severity } from '../src/core/types';

interface IgnoreEntry {
  prefix?: string;
  file?: string;
  ruleIds?: string[];
  reason?: string;
}

interface SelfAuditConfig {
  format?: string;
  ignore?: IgnoreEntry[];
}

const SRC_ROOT = join(process.cwd(), 'src');
const CONFIG_PATH = join(process.cwd(), 'scripts', 'self-audit.config.json');
const FORBIDDEN_PREFIXES = new Set(['core', 'components', 'state', 'lib']);

function walk(directory: string): string[] {
  const result: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = join(directory, entry.name);
    if (entry.isDirectory()) result.push(...walk(full));
    else result.push(full);
  }
  return result;
}

function loadConfig(): IgnoreEntry[] {
  if (!existsSync(CONFIG_PATH)) return [];
  let config: SelfAuditConfig;
  try {
    config = JSON.parse(readFileSync(CONFIG_PATH, 'utf8')) as SelfAuditConfig;
  } catch {
    throw new Error('scripts/self-audit.config.json 不是合法 JSON');
  }
  if (config.format !== 'vibelens.selfaudit/1') throw new Error('自检忽略配置格式必须为 vibelens.selfaudit/1');
  const ignore = config.ignore ?? [];
  for (const entry of ignore) {
    if (!entry.reason || entry.reason.trim().length < 6) {
      throw new Error(`忽略条目缺少理由：${entry.file ?? entry.prefix ?? '(unknown)'}`);
    }
    if (entry.prefix) {
      const normalized = entry.prefix.replace(/\/+$/, '');
      if (FORBIDDEN_PREFIXES.has(normalized)) {
        throw new Error(`禁止忽略核心目录：${entry.prefix}`);
      }
    }
    if (!entry.prefix && !entry.file) throw new Error(`忽略条目必须声明 prefix 或 file：${entry.reason}`);
    if (entry.file && (!entry.ruleIds || entry.ruleIds.length === 0)) {
      throw new Error(`按文件忽略必须声明 ruleIds：${entry.file}`);
    }
  }
  return ignore;
}

function ignoredByPrefix(path: string, ignore: IgnoreEntry[]): IgnoreEntry | null {
  for (const entry of ignore) {
    if (!entry.prefix) continue;
    if (path === entry.prefix.replace(/\/+$/, '') || path.startsWith(entry.prefix)) return entry;
  }
  return null;
}

function ignoredRule(finding: Finding, ignore: IgnoreEntry[]): IgnoreEntry | null {
  for (const entry of ignore) {
    if (entry.file !== finding.file) continue;
    if (!entry.ruleIds?.includes(finding.ruleId)) continue;
    return entry;
  }
  return null;
}

function severityCount(findings: Finding[], severity: Severity): number {
  return findings.filter((finding) => finding.severity === severity).length;
}

function main(): void {
  let ignore: IgnoreEntry[];
  try {
    ignore = loadConfig();
  } catch (error) {
    console.log(`SELF-AUDIT CONFIG FAIL: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
    return;
  }

  const allPaths = walk(SRC_ROOT);
  const rawFiles = allPaths.map((full) => ({
    path: relative(SRC_ROOT, full).replace(/\\/g, '/'),
    content: readFileSync(full, 'utf8'),
  }));

  const kept: typeof rawFiles = [];
  const skipped: { path: string; reason: string }[] = [];
  for (const file of rawFiles) {
    const entry = ignoredByPrefix(file.path, ignore);
    if (entry) {
      skipped.push({ path: file.path, reason: entry.reason ?? '' });
      continue;
    }
    kept.push(file);
  }

  const normalized = normalizeFileSet(kept, { stripRoot: false });
  const analysis = analyzeSync(normalized.files);
  const rawFindings = analysis.audit.findings;
  const ignoredFindings: { finding: Finding; reason: string }[] = [];
  const findings: Finding[] = [];
  for (const finding of rawFindings) {
    const entry = ignoredRule(finding, ignore);
    if (entry) {
      ignoredFindings.push({ finding, reason: entry.reason ?? '' });
      continue;
    }
    findings.push(finding);
  }

  const snapshot = computeHealthSnapshot({
    parseCoverage: collectParseCoverage(normalized.files, analysis.parsedFiles),
    label: '码镜 VibeLens（自检）',
    files: normalized.files,
    graph: analysis.graph,
    findings,
    dependencies: analysis.dependencies,
    // 自检不联网，供应链维度按结构性满分计；阻断判定仍以静态规则为准。
    supplyDegraded: false,
    preset: 'full',
  });

  console.log('============================================================');
  console.log('码镜 VibeLens · 自检（npm run audit:self）');
  console.log('============================================================');
  console.log(`FILES      ${normalized.files.length}（忽略目录 ${skipped.length} 个文件）`);
  console.log(`AST        parsed=${analysis.parsedFiles.length} errors=${analysis.parseErrors.length} ${analysis.parseMs}ms`);
  console.log(
    `GRAPH      nodes=${analysis.graph.nodes.length} edges=${analysis.graph.edges.length} scc=${analysis.graph.cycleComponentCount} cycleFiles=${analysis.graph.cycleFileCount} unresolved=${analysis.graph.unresolved.length}`,
  );
  console.log(`RULES      ${analysis.audit.stats.ruleCount} · ${analysis.audit.stats.durationMs}ms`);
  console.log(
    `FINDINGS   total=${findings.length} blocker=${severityCount(findings, 'blocker')} warning=${severityCount(
      findings,
      'warning',
    )} missing=${severityCount(findings, 'missing')}`,
  );
  console.log(
    `READINESS  ${snapshot.readiness} / 100 · 安全 ${snapshot.dimensions.security} · 供应链 ${snapshot.dimensions.supply} · 部署 ${snapshot.dimensions.deploy} · 架构 ${snapshot.dimensions.architecture} · 视觉 ${snapshot.dimensions.visual}`,
  );
  console.log(`BLOCKERS   ${snapshot.blockers} · SUPPLY BLOCKERS ${snapshot.supplyBlockers}`);

  if (skipped.length > 0) {
    console.log('\nIGNORED FILES（目录级）');
    const grouped = new Map<string, { count: number; reason: string }>();
    for (const item of skipped) {
      const parent = item.path.split('/').slice(0, 1).join('/');
      const current = grouped.get(parent) ?? { count: 0, reason: item.reason };
      current.count += 1;
      grouped.set(parent, current);
    }
    for (const [prefix, info] of [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      console.log(`  ${prefix}/ ×${info.count}  ${info.reason}`);
    }
  }

  if (ignoredFindings.length > 0) {
    console.log('\nIGNORED FINDINGS（规则字面量）');
    for (const item of ignoredFindings) {
      console.log(`  ${item.finding.ruleId} ${item.finding.file}:${item.finding.line}  ${item.reason}`);
    }
  }

  console.log('\nFINDINGS LIST');
  if (findings.length === 0) console.log('  （无）');
  for (const finding of findings.slice(0, 60)) {
    console.log(
      `  ${finding.severity.padEnd(7)} ${finding.ruleId.padEnd(9)} ${finding.file}:${finding.line}  ${finding.title}`,
    );
  }
  if (findings.length > 60) console.log(`  …其余 ${findings.length - 60} 条`);

  if (analysis.parseErrors.length > 0) {
    console.log('\nPARSE ERRORS');
    for (const error of analysis.parseErrors.slice(0, 20)) console.log(`  ${error}`);
  }
  if (analysis.graph.unresolved.length > 0) {
    console.log('\nUNRESOLVED');
    for (const item of analysis.graph.unresolved.slice(0, 20)) {
      console.log(`  ${item.from}:${item.line}  ${item.specifier}`);
    }
  }

  const blockers = severityCount(findings, 'blocker');
  const gate = blockers === 0 && snapshot.readiness >= 95 && analysis.parseErrors.length === 0;
  console.log('\n============================================================');
  console.log(`GATE       blockers=${blockers}（要求 0） readiness=${snapshot.readiness}（要求 ≥95） parseErrors=${analysis.parseErrors.length}（要求 0）`);
  console.log(gate ? 'SELF-AUDIT: PASS' : 'SELF-AUDIT: FAIL');
  console.log('============================================================');
  if (!gate) process.exitCode = 1;
}

main();
