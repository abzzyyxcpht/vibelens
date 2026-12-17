import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyzeSync } from '../src/core/analyze';
import { buildDependencyMatrix } from '../src/core/graph/matrix';
import { renderMermaidGraph } from '../src/core/graph/mermaid';
import type { ArchitectureGraph, Finding } from '../src/core/types';
import { analyzeSample, makeFiles } from './helpers';

describe('确定性 Mermaid 架构图导出（renderMermaidGraph）', () => {
  it('在 xss-coupling-lab 样本中生成合法 flowchart LR、四层子图、循环边、风险样式且逐字节确定性', () => {
    const analysis = analyzeSample('xss-coupling-lab');
    const first = renderMermaidGraph(analysis.graph, analysis.audit.findings);
    const second = renderMermaidGraph(analysis.graph, analysis.audit.findings);

    // 逐字节确定性
    expect(second).toEqual(first);
    expect(first.trimmed).toBe(false);
    expect(first.nodeCount).toBeGreaterThanOrEqual(10);
    expect(first.edgeCount).toBeGreaterThan(0);

    // 顶行与四层子图
    expect(first.code.startsWith('flowchart LR\n')).toBe(true);
    expect(first.code).toContain('subgraph ui["UI 门面"]');
    expect(first.code).toContain('subgraph logic["业务逻辑"]');
    expect(first.code).toContain('subgraph data["数据存储"]');
    expect(first.code).toContain('subgraph external["外部连接"]');

    // 循环边标注与风险样式
    expect(first.code).toContain('-. 循环 .->');
    expect(first.code).toContain('-->');
    expect(first.code).toContain(':::blocker');
    expect(first.code).toContain('classDef blocker ');
    expect(first.code).toContain('classDef warning ');

    // 所有节点 ID 均归一化为 n0, n1, ...
    const nodeLines = first.code
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => /^n\d+\["/.test(line));
    expect(nodeLines).toHaveLength(first.nodeCount);
  });

  it('在 ai-research-backend 样本中干净渲染 Python 与 Go 节点，且支持外部包开关', () => {
    const analysis = analyzeSample('ai-research-backend');
    const filesOnly = renderMermaidGraph(analysis.graph, analysis.audit.findings);
    const withPackages = renderMermaidGraph(analysis.graph, analysis.audit.findings, {
      includePackages: true,
    });

    expect(filesOnly.code.startsWith('flowchart LR\n')).toBe(true);
    expect(filesOnly.code).toMatch(/n\d+\["[^"]+\.py"\]/);
    expect(filesOnly.code).toMatch(/n\d+\["[^"]+\.go"\]/);
    expect(filesOnly.code).toContain('["app/main.py"]');
    expect(filesOnly.code).toContain('["cmd/gateway/main.go"]');
    expect(filesOnly.code).not.toContain('["pkg: ');

    expect(withPackages.nodeCount).toBeGreaterThan(filesOnly.nodeCount);
    expect(withPackages.code).toContain('["pkg: ');
  });

  it('节点超过 maxNodes 时按核心风险子图裁剪，并安全转义特殊路径字符', () => {
    const analysis = analyzeSample('xss-coupling-lab');
    const trimmed = renderMermaidGraph(analysis.graph, analysis.audit.findings, { maxNodes: 4 });

    expect(trimmed.trimmed).toBe(true);
    expect(trimmed.nodeCount).toBeLessThanOrEqual(4);
    expect(trimmed.nodeCount).toBeGreaterThan(0);
    expect(trimmed.totalFileCount).toBeGreaterThan(trimmed.nodeCount);
    expect(trimmed.code.startsWith('flowchart LR\n%% 已裁剪')).toBe(true);
    expect(trimmed.code).toContain('非完整架构');

    // 特殊字符路径（引号、括号、中括号）转义不破坏 Mermaid 语法
    const syntheticGraph: ArchitectureGraph = {
      nodes: [
        {
          id: 'file:src/ui/View(1)[a]"q"&<x>.tsx',
          path: 'src/ui/View(1)[a]"q"&<x>.tsx',
          kind: 'file',
          layer: 'ui',
          layerReason: 'test',
          loc: 10,
          fanIn: 0,
          fanOut: 1,
          hasJsx: true,
        },
        {
          id: 'file:src/logic/core.ts',
          path: 'src/logic/core.ts',
          kind: 'file',
          layer: 'logic',
          layerReason: 'test',
          loc: 20,
          fanIn: 1,
          fanOut: 0,
          hasJsx: false,
        },
      ],
      edges: [
        {
          id: 'e1',
          from: 'file:src/ui/View(1)[a]"q"&<x>.tsx',
          to: 'file:src/logic/core.ts',
          kind: 'import',
          symbols: [],
          line: 1,
        },
      ],
      cycles: [],
      cycleMembers: [],
      cycleComponentCount: 0,
      cycleFileCount: 0,
      layerStats: {
        ui: { files: 1, loc: 10, edges: 1 },
        logic: { files: 1, loc: 20, edges: 0 },
        data: { files: 0, loc: 0, edges: 0 },
        external: { files: 0, loc: 0, edges: 0 },
      },
      entryPaths: [],
      unresolved: [],
    };
    const syntheticFindings: Finding[] = [];
    const escaped = renderMermaidGraph(syntheticGraph, syntheticFindings);

    expect(escaped.code).toContain('n1["src/ui/View(1)[a]&quot;q&quot;&amp;&lt;x&gt;.tsx"]');
    expect(escaped.code).toContain('n1 --> n0');
  });
});

describe('DSM 依赖结构矩阵筛选基础数据与视觉对比度自检', () => {
  it('在 xss-coupling-lab 中可按全部边 / 逆向与循环 / 仅循环稳定分类矩阵单元格', () => {
    const analysis = analyzeSample('xss-coupling-lab');
    const matrix = buildDependencyMatrix(analysis.graph, analysis.audit.findings);
    const cycleCells = matrix.cells.filter((cell) => cell.relation === 'cycle');
    const violationCells = matrix.cells.filter(
      (cell) => cell.relation === 'reverse' || cell.relation === 'cycle',
    );

    expect(matrix.cells.length).toBeGreaterThan(violationCells.length);
    expect(violationCells.length).toBeGreaterThanOrEqual(cycleCells.length);
    expect(cycleCells.length).toBeGreaterThanOrEqual(3);
  });

  it('architecture-explorer.css 通过全部视觉防呆与 WCAG AA 对比度规则（零告警）', () => {
    const files = makeFiles([
      { path: 'src/styles/tokens.css', content: readFileSync('src/styles/tokens.css', 'utf8') },
      {
        path: 'src/styles/architecture-explorer.css',
        content: readFileSync('src/styles/architecture-explorer.css', 'utf8'),
      },
    ]);
    const result = analyzeSync(files);
    const explorerFindings = result.audit.findings.filter(
      (finding) => finding.file === 'src/styles/architecture-explorer.css',
    );
    expect(explorerFindings).toEqual([]);
  });
});
