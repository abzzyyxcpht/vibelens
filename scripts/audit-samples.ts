import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { analyzeSync } from '../src/core/analyze';
import { aggregateBlastRadius, computeBlastRadius } from '../src/core/graph/blastRadius';
import { normalizeFileSet } from '../src/core/ingest/fileFilter';
import { SAMPLE_PROJECTS } from '../src/samples/manifest';
import { traeSoloCompiler } from '../src/core/compiler/traeSolo';
import type { Finding, Severity } from '../src/core/types';

const SAMPLE_ROOT = join(process.cwd(), 'src', 'samples');

function walk(dir: string): string[] {
  const result: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) result.push(...walk(full));
    else result.push(full);
  }
  return result;
}

function loadSampleFiles(sampleId: string) {
  const root = join(SAMPLE_ROOT, sampleId);
  const rawFiles = walk(root).map((full) => ({
    path: relative(root, full).replace(/\\/g, '/'),
    content: readFileSync(full, 'utf8'),
  }));
  return normalizeFileSet(rawFiles, { stripRoot: false });
}

function formatLines(items: string[], indent = '  '): string {
  return items.map((item) => `${indent}${item}`).join('\n');
}

function severityOf(findings: Finding[], severity: Severity): number {
  return findings.filter((finding) => finding.severity === severity).length;
}

const EXPECTED: Record<string, string[]> = {
  'saas-ops-console': ['SEC-001', 'SEC-003', 'SEC-005', 'AUTH-001'],
  'ghpages-hollow-launch': ['DEP-001', 'DEP-004', 'DEP-005', 'HOL-002', 'VIS-001'],
  'xss-coupling-lab': ['XSS-001', 'XSS-002', 'XSS-004', 'XSS-006'],
  'ai-research-backend': ['SEC-008', 'SEC-009', 'SEC-010', 'PY-002', 'PY-003', 'PY-004', 'GO-001', 'GO-002'],
};

let failed = false;

for (const sample of SAMPLE_PROJECTS) {
  console.log(`\n============================================================`);
  console.log(`SAMPLE ${sample.id} — ${sample.title}`);
  console.log(`============================================================`);

  const normalized = loadSampleFiles(sample.id);
  const analysis = analyzeSync(normalized.files);
  const { graph, audit } = analysis;

  const layerCounts = (['ui', 'logic', 'data', 'external'] as const)
    .map((layer) => `${layer}=${graph.layerStats[layer].files}`)
    .join(' ');
  const ruleHits = new Map<string, number>();
  for (const finding of audit.findings) ruleHits.set(finding.ruleId, (ruleHits.get(finding.ruleId) ?? 0) + 1);

  console.log(`FILES      ${normalized.files.length} (skipped ${normalized.skipped.length})`);
  console.log(`AST        parsed=${analysis.parsedFiles.length} errors=${analysis.parseErrors.length} ${analysis.parseMs}ms`);
  console.log(
    `GRAPH      nodes=${graph.nodes.length} edges=${graph.edges.length} scc=${graph.cycleComponentCount} cycleFiles=${graph.cycleFileCount} layers(${layerCounts})`,
  );
  console.log(`UNRESOLVED ${graph.unresolved.length}`);
  console.log(
    `FINDINGS   total=${audit.findings.length} blocker=${severityOf(audit.findings, 'blocker')} warning=${severityOf(
      audit.findings,
      'warning',
    )} missing=${severityOf(audit.findings, 'missing')} audit=${audit.stats.durationMs}ms`,
  );
  console.log(
    `RULES      ${[...ruleHits.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([rule, count]) => `${rule}:${count}`)
      .join(' ')}`,
  );

  if (graph.cycles.length > 0) {
    console.log(
      'CYCLE      ' +
        graph.cycles.map((cycle) => cycle.join(' -> ')).join(' | ') +
        ` (unique files ${new Set(graph.cycles.flat()).size})`,
    );
  }

  console.log('TOP DEFECTS');
  console.log(
    formatLines(
      audit.findings
        .slice(0, 8)
        .map(
          (finding) =>
            `${finding.severity.padEnd(7)} ${finding.ruleId.padEnd(8)} ${finding.cwe.padEnd(9)} ${finding.file}:${finding.line}  ${finding.title}`,
        ),
    ),
  );

  let best: { finding: Finding; score: number } | null = null;
  for (const finding of audit.findings) {
    const blast = computeBlastRadius(graph, normalized.files, finding.file, finding);
    const weight = blast.score + (finding.severity === 'blocker' ? 40 : finding.severity === 'warning' ? 10 : 2);
    if (!best || weight > best.score) best = { finding, score: weight };
  }
  if (best) {
    const blast = computeBlastRadius(graph, normalized.files, best.finding.file, best.finding);
    console.log('BLAST');
    console.log(`  target    ${blast.targetPath} (${best.finding.ruleId})`);
    console.log(`  score     ${blast.score}`);
    console.log(
      `  impact    files=${blast.metrics.affectedFiles} loc=${blast.metrics.affectedLoc} crossLayer=${blast.metrics.crossLayerEdges} extContracts=${blast.metrics.externalContracts} cycleMembers=${blast.metrics.cycleMembers} fanIn=${blast.metrics.fanIn}`,
    );
    console.log(`  surgical  ${blast.surgicalTargets.length} -> ${blast.surgicalTargets.map((item) => item.path).join(', ')}`);
    console.log(`  frozen    ${blast.frozenWhitelist.length}`);
    console.log(formatLines(blast.narrative.slice(0, 4)));
  }

  const aggregate = aggregateBlastRadius(audit.findings, graph, normalized.files);
  console.log(
    `SCOPE      targets=${aggregate.targets.length} frozen=${aggregate.frozen.length} maxScore=${aggregate.maxScore}`,
  );

  try {
    const contract = traeSoloCompiler.compile({
      projectLabel: sample.title,
      sourceKind: 'sample',
      generatedAt: '2026-01-01T00:00:00.000Z',
      findings: audit.findings,
      files: normalized.files,
      graph,
    });
    const spec = contract.artifacts.find((artifact) => artifact.path === contract.specPath);
    const guard = contract.artifacts.find((artifact) => artifact.path === contract.rulesPath);
    console.log(
      `CONTRACT  ${contract.contractId} targets=${contract.summary.targets} frozen=${contract.summary.frozen} specBytes=${spec?.content.length ?? 0} guardBytes=${guard?.content.length ?? 0}`,
    );
    const compileOk =
      Boolean(spec?.content.includes('冻结白名单')) &&
      Boolean(guard?.content.includes('vibe-guard')) &&
      contract.summary.targets > 0 &&
      contract.summary.frozen > 0;
    if (!compileOk) {
      failed = true;
      console.log('  FAIL   契约内容缺少靶点 / 冻结清单');
    }
  } catch (error) {
    failed = true;
    console.log(`  FAIL   contract compile: ${error instanceof Error ? error.message : String(error)}`);
  }

  const missingRules = (EXPECTED[sample.id] ?? []).filter((rule) => !ruleHits.has(rule));
  if (analysis.parseErrors.length > 0) {
    failed = true;
    console.log(`  FAIL   AST 解析错误：${analysis.parseErrors.join(' | ')}`);
  }
  if (missingRules.length > 0) {
    failed = true;
    console.log(`  FAIL   缺少预期规则命中：${missingRules.join(', ')}`);
  }
  if (sample.id === 'xss-coupling-lab' && graph.cycles.length === 0) {
    failed = true;
    console.log('  FAIL   预期存在循环依赖，实际为 0');
  }

  console.log(
    `  CHECK  ast=${analysis.parseErrors.length === 0 ? 'PASS' : 'FAIL'} rules=${
      missingRules.length === 0 ? 'PASS' : 'FAIL'
    } findings=${audit.findings.length > 0 ? 'PASS' : 'FAIL'}`,
  );
}

console.log(`\n============================================================`);
console.log(failed ? 'AUDIT RESULT: FAIL' : 'AUDIT RESULT: PASS');
console.log('============================================================');
if (failed) process.exitCode = 1;
