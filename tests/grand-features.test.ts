import { describe, expect, it } from 'vitest';
import { compileContextCapsule, estimateTokens } from '../src/core/compiler/contextCapsule';
import { buildDependencyMatrix } from '../src/core/graph/matrix';
import { buildCouplingPoints, computeStackComposition } from '../src/core/health/composition';
import { analyzeSample } from './helpers';

describe('依赖结构矩阵（DSM）', () => {
  it('在 xss-coupling-lab 样本中识别循环边、分层纯净度与耦合密度，且输出确定性一致', () => {
    const analysis = analyzeSample('xss-coupling-lab');
    const matrix = buildDependencyMatrix(analysis.graph, analysis.audit.findings);

    expect(matrix.rows.length).toBeGreaterThanOrEqual(10);
    expect(matrix.hiddenFiles).toBe(0);
    expect(matrix.cycleEdgeCount).toBeGreaterThanOrEqual(3);
    expect(matrix.layerPurity).toBeGreaterThanOrEqual(0);
    expect(matrix.layerPurity).toBeLessThan(100);
    expect(matrix.couplingDensity).toBeGreaterThan(0);

    // 所有循环边都对应同一 SCC 内的节点对
    const cycleCells = matrix.cells.filter((cell) => cell.relation === 'cycle');
    expect(cycleCells.length).toBe(matrix.cycleEdgeCount);
    expect(cycleCells.some((cell) => cell.fromPath === 'src/lib/api.js')).toBe(true);

    // 确定性：再次调用逐项一致
    const repeat = buildDependencyMatrix(analysis.graph, analysis.audit.findings);
    expect(repeat.rows.map((r) => r.path)).toEqual(matrix.rows.map((r) => r.path));
    expect(repeat.cells).toEqual(matrix.cells);
  });

  it('支持按上限裁剪并保留核心文件统计', () => {
    const analysis = analyzeSample('saas-ops-console');
    const full = buildDependencyMatrix(analysis.graph, analysis.audit.findings, 28);
    const trimmed = buildDependencyMatrix(analysis.graph, analysis.audit.findings, 6);

    expect(trimmed.rows).toHaveLength(6);
    expect(trimmed.totalFiles).toBe(full.totalFiles);
    expect(trimmed.hiddenFiles).toBe(full.totalFiles - 6);
    // 整仓分层纯净度不受展示裁剪影响
    expect(trimmed.layerPurity).toBe(full.layerPurity);
    expect(trimmed.totalFileEdges).toBe(full.totalFileEdges);
  });
});

describe('TRAE 上下文手术包编译器（Context Capsule）', () => {
  it('能为任意选中文件生成含上下游契约与冻结护栏的精简上下文，并量化 Token 压缩', () => {
    const analysis = analyzeSample('saas-ops-console');
    const result = compileContextCapsule({
      projectLabel: 'SaaS 运营台',
      targetPath: 'src/lib/supabase.ts',
      files: analysis.files,
      parsed: analysis.parsedFiles,
      graph: analysis.graph,
      findings: analysis.audit.findings,
      dependencies: analysis.dependencies,
    });

    expect(result.fullRepoTokens).toBeGreaterThan(200);
    expect(result.capsuleTokens).toBeGreaterThan(50);
    expect(result.callers.length).toBeGreaterThanOrEqual(3);
    expect(result.frozenPaths.length).toBeGreaterThanOrEqual(4);
    expect(result.markdown).toContain('# TRAE 上下文手术包 · src/lib/supabase.ts');
    expect(result.markdown).toContain('## 2. 修改边界与只读护栏');
    expect(result.markdown).toContain('## 3. 上游调用契约');
    expect(result.markdown).toContain('## 5. 目标文件源码');
    // 关闭目标源码时 Token 显著减少
    const compact = compileContextCapsule({
      projectLabel: 'SaaS 运营台',
      targetPath: 'src/lib/supabase.ts',
      files: analysis.files,
      parsed: analysis.parsedFiles,
      graph: analysis.graph,
      findings: analysis.audit.findings,
      dependencies: analysis.dependencies,
      options: { includeSource: false },
    });
    expect(compact.capsuleTokens).toBeLessThan(result.capsuleTokens);
    expect(compact.savedPercent).toBeGreaterThanOrEqual(result.savedPercent);
  });

  it('在存在循环依赖的文件中自动附带优先拆环边提示，且 Token 估算对中英文均确定性', () => {
    const analysis = analyzeSample('xss-coupling-lab');
    const result = compileContextCapsule({
      projectLabel: '评论区',
      targetPath: 'src/lib/api.js',
      files: analysis.files,
      parsed: analysis.parsedFiles,
      graph: analysis.graph,
      findings: analysis.audit.findings,
      dependencies: analysis.dependencies,
    });

    expect(result.markdown).toContain('依赖环警告');
    expect(estimateTokens('')).toBe(0);
    expect(estimateTokens('const a = 1;')).toBeGreaterThan(0);
    expect(estimateTokens('码镜端侧架构透视')).toBeGreaterThan(estimateTokens('vibelens'));
  });
});

describe('技术栈构成与耦合象限（composition）', () => {
  it('准确汇总 Python + Go 科研样本的语言占比与耦合象限坐标', () => {
    const analysis = analyzeSample('ai-research-backend');
    const slices = computeStackComposition(analysis.files);

    expect(slices.some((item) => item.id === 'python')).toBe(true);
    expect(slices.some((item) => item.id === 'go')).toBe(true);
    expect(slices[0].loc).toBeGreaterThanOrEqual(slices[slices.length - 1].loc);

    const coupling = buildCouplingPoints(analysis.graph, analysis.audit.findings);
    expect(coupling.points.length).toBeGreaterThanOrEqual(8);
    expect(coupling.maxFanIn).toBeGreaterThanOrEqual(2);
    expect(coupling.maxFanOut).toBeGreaterThanOrEqual(2);
    expect(coupling.points.some((point) => point.worstSeverity === 'blocker')).toBe(true);
  });
});
