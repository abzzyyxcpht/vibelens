import { describe, expect, it } from 'vitest';
import { analyzeSync } from '../src/core/analyze';
import { inspectContract } from '../src/core/compiler/quality';
import { traeSoloCompiler } from '../src/core/compiler/traeSolo';
import { aggregateBlastRadius } from '../src/core/graph/blastRadius';
import { buildArchitectureGraph } from '../src/core/graph/buildGraph';
import { recommendCycleBreaks } from '../src/core/graph/cycleBreak';
import { simulateChange } from '../src/core/graph/simulate';
import { parseProjectSync } from '../src/core/parsers/parseProject';
import { loadSampleFiles, makeFiles } from './helpers';

describe('最小影响拆环建议（cycleBreak）', () => {
  it('在真实样本 xss-coupling-lab 中定位可消除循环依赖的最小影响边', () => {
    const files = loadSampleFiles('xss-coupling-lab');
    const analysis = analyzeSync(files);
    expect(analysis.graph.cycleComponentCount).toBe(1);

    const recs = recommendCycleBreaks(analysis.graph);
    expect(recs.length).toBe(1);
    const rec = recs[0];
    expect(rec.cycleDelta).toBe(-1);
    expect(rec.line).toBeGreaterThan(0);

    // 推荐结果必须经 simulateChange 验证一致
    const verified = simulateChange(analysis.graph, {
      kind: 'remove-edge',
      from: `file:${rec.fromPath}`,
      to: `file:${rec.toPath}`,
    });
    expect(verified.cycleDelta).toBe(-1);
  });

  it('优先建议断开逆向跨层依赖（例如数据层反向依赖界面层）', () => {
    const files = makeFiles([
      { path: 'src/components/Panel.ts', content: "import { load } from '../data/repo';\nexport const ui = load;" },
      { path: 'src/data/repo.ts', content: "import { ui } from '../components/Panel';\nexport function load() { return ui; }" },
    ]);
    const parsed = parseProjectSync(files);
    const { graph } = buildArchitectureGraph(files, parsed.files);
    const recs = recommendCycleBreaks(graph);
    expect(recs.length).toBe(1);
    expect(recs[0].fromPath).toBe('src/data/repo.ts');
    expect(recs[0].toPath).toBe('src/components/Panel.ts');
    expect(recs[0].isLayerInversion).toBe(true);
    expect(recs[0].cycleDelta).toBe(-1);
  });

  it('无环项目返回空建议', () => {
    const files = makeFiles([
      { path: 'src/a.ts', content: "import { b } from './b';\nexport const a = b;" },
      { path: 'src/b.ts', content: 'export const b = 1;' },
    ]);
    const analysis = analyzeSync(files);
    expect(recommendCycleBreaks(analysis.graph)).toEqual([]);
  });

  it('靶点处于循环依赖时，TRAE SOLO 契约附带 §2.1 拆环建议且仍通过七项质量门禁', () => {
    const files = loadSampleFiles('xss-coupling-lab');
    const analysis = analyzeSync(files);
    const cycleFinding = analysis.audit.findings.find((item) => item.file === 'src/state/session.js');
    expect(cycleFinding).toBeDefined();

    const selected = [cycleFinding!];
    const scope = aggregateBlastRadius(selected, analysis.graph, files);
    const contract = traeSoloCompiler.compile({
      projectLabel: 'xss-coupling-lab',
      sourceKind: 'sample',
      generatedAt: '2026-12-11T00:00:00.000Z',
      findings: selected,
      files,
      graph: analysis.graph,
    });
    const spec = contract.artifacts.find((item) => item.path === contract.specPath)?.content ?? '';
    expect(spec).toContain('## 2.1 推荐拆环边界');

    const quality = inspectContract({
      contract,
      selected,
      findings: analysis.audit.findings,
      files,
      stale: false,
      expectedTargets: scope.targets.map((item) => item.path),
      expectedFrozen: scope.frozen.map((item) => item.path),
    });
    expect(quality.ready).toBe(true);
  });
});
