import { describe, expect, it } from 'vitest';
import { computeBlastRadius } from '../src/core/graph/blastRadius';
import { buildImpactChain } from '../src/core/graph/impact';
import { analyzeSample } from './helpers';

describe('风险影响链', () => {
  it('omits stale relationships that have no path in the current graph', () => {
    const { graph, files } = analyzeSample('xss-coupling-lab');
    const blast = computeBlastRadius(graph, files, 'src/state/session.js', null);
    expect(blast.directImporters.length).toBeGreaterThan(0);
    const chain = buildImpactChain({ ...graph, edges: [] }, blast);
    expect(chain.upstream).toEqual([]);
    expect(chain.downstream).toEqual([]);
  });
  it('区分直接与传递 AST 路径，并保持确定性', () => {
    const analysis = analyzeSample('xss-coupling-lab');
    const finding = analysis.audit.findings.find((item) => item.ruleId === 'XSS-002');
    expect(finding).toBeTruthy();
    const blast = computeBlastRadius(analysis.graph, analysis.files, finding!.file, finding!);
    const first = buildImpactChain(analysis.graph, blast);
    const second = buildImpactChain(analysis.graph, blast);

    expect(first).toEqual(second);
    expect(first.upstream.some((item) => item.evidence === 'ast-direct')).toBe(true);
    expect(first.upstream.every((item) => item.path.at(-1) === finding!.file)).toBe(true);
    expect(first.downstream.every((item) => item.path[0] === finding!.file)).toBe(true);
    expect(first.upstream.some((item) => item.evidence === 'ast-transitive')).toBe(true);
  });

  it('同源字面量单独标为推断影响，不冒充依赖边', () => {
    const analysis = analyzeSample('saas-ops-console');
    const finding = analysis.audit.findings.find((item) => item.ruleId === 'SEC-003');
    expect(finding).toBeTruthy();
    const blast = computeBlastRadius(analysis.graph, analysis.files, finding!.file, finding!);
    const chain = buildImpactChain(analysis.graph, blast);

    expect(blast.sharedLiteralFiles.length).toBeGreaterThan(0);
    expect(chain.inferred).toHaveLength(blast.sharedLiteralFiles.length);
    expect(chain.inferred.every((item) => item.evidence === 'literal-inferred')).toBe(true);
    expect(chain.upstream.every((item) => item.evidence !== 'literal-inferred')).toBe(true);
  });
});
