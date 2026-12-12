import { describe, expect, it } from 'vitest';
import { analyzeSync } from '../src/core/analyze';
import { normalizeFileSet } from '../src/core/ingest/fileFilter';
import { buildHealthPassport, computeHealthSnapshot } from '../src/core/health/metrics';
import { collectParseCoverage, describeParseCoverage } from '../src/core/health/parseCoverage';
import { renderPassportMarkdown, renderPassportSummary } from '../src/core/health/passport';
import { buildReleaseReview } from '../src/core/health/releaseReview';

describe('解析覆盖证据', () => {
  it('distinguishes syntax failure, recovered AST and intentional text-only scanning without discarding usable edges', () => {
    const { files } = normalizeFileSet([
      { path: 'src/a.js', content: "import { b } from './b'; export const a = b;" },
      { path: 'src/b.js', content: 'export const b = 1;' },
      { path: 'src/bad.js', content: 'export function incomplete( {' },
      { path: 'src/partial.js', content: 'const n = 1; const n = 2; export { n };' },
      { path: 'data.json', content: '{}' },
    ]);
    const analysis = analyzeSync(files);
    const coverage = collectParseCoverage(files, analysis.parsedFiles);
    expect(coverage).toEqual({ unavailable: ['src/bad.js'], recovered: ['src/partial.js'], textOnly: 1 });
    expect(analysis.graph.edges.some(e => e.from === 'file:src/a.js' && e.to === 'file:src/b.js')).toBe(true);
    const snapshot = computeHealthSnapshot({ label: 'mixed', files, graph: analysis.graph, findings: analysis.audit.findings,
      dependencies: [], preset: 'full', supplyDegraded: false, parseCoverage: coverage });
    const passport = buildHealthPassport(snapshot);
    expect(passport.verdict).toBe('incomplete');
    expect(renderPassportMarkdown(passport)).toContain('部分结构可用 1 个');
    expect(renderPassportSummary(passport, 'full', false)).toContain('结构解析失败 1 个');
    expect(buildReleaseReview(snapshot, [], 'idle').checks.find(check => check.id === 'architecture')?.status).toBe('unchecked');
    expect(describeParseCoverage(undefined, 5)).toContain('未记录');
  });
});
