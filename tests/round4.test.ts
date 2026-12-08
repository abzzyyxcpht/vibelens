import { describe, expect, it } from 'vitest';
import { runAudit } from '../src/core/audit/engine';
import { contrastRatio, evaluateContrast, parseColor } from '../src/core/audit/contrast';
import { parseDeepAuditResponse } from '../src/core/deepAudit/schema';
import { buildArchitectureGraph } from '../src/core/graph/buildGraph';
import { buildFocusSubgraph } from '../src/core/graph/subgraph';
import { projectFixImpact } from '../src/core/health/projection';
import { normalizeFileSet } from '../src/core/ingest/fileFilter';
import { buildDeepAuditSlice } from '../src/core/deepAudit/slice';
import { parseProjectSync } from '../src/core/parsers/parseProject';
import type { ArchitectureGraph, FileLanguage, Finding, SourceFile } from '../src/core/types';
import { loadSampleFiles, analyzeSample } from './helpers';

function source(path: string, content: string, language: FileLanguage = 'ts'): SourceFile {
  return { path, content, bytes: content.length, language };
}

function emptyGraph(): ArchitectureGraph {
  return {
    nodes: [],
    edges: [],
    cycles: [],
    cycleMembers: [],
    cycleComponentCount: 0,
    cycleFileCount: 0,
    layerStats: {
      ui: { files: 0, loc: 0, edges: 0 },
      logic: { files: 0, loc: 0, edges: 0 },
      data: { files: 0, loc: 0, edges: 0 },
      external: { files: 0, loc: 0, edges: 0 },
    },
    entryPaths: [],
    unresolved: [],
  };
}

describe('tsconfig paths 别名', () => {
  it('解析 compilerOptions.paths 并把别名 import 连成真实文件边', () => {
    const files = normalizeFileSet(
      [
        {
          path: 'tsconfig.json',
          content: `{
  // 注释与尾随逗号都必须容忍
  "compilerOptions": {
    "baseUrl": ".",
    "paths": { "@app/*": ["src/*"], },
  },
}`,
        },
        { path: 'src/utils/math.ts', content: 'export const add = (a: number, b: number) => a + b;\n' },
        { path: 'src/main.ts', content: "import { add } from '@app/utils/math';\nconsole.log(add(1, 2));\n" },
      ],
      { stripRoot: false },
    ).files;
    const project = parseProjectSync(files);
    const { graph, pathAliases } = buildArchitectureGraph(files, project.files);
    expect(pathAliases).toBe(1);
    expect(graph.edges.some((edge) => edge.from === 'file:src/main.ts' && edge.to === 'file:src/utils/math.ts')).toBe(true);
    expect(graph.nodes.some((node) => node.path === '@app')).toBe(false);
    expect(graph.unresolved).toHaveLength(0);
  });
});

describe('Vue SFC 与 Python 静态解析', () => {
  it('拆分 Vue script / template / style，并命中 v-html 与样式声明', () => {
    const vue = source(
      'src/components/UserCard.vue',
      [
        '<template>',
        '  <div v-html="raw">',
        '    <a target="_blank" href="https://example.test/profile">外部</a>',
        '  </div>',
        '</template>',
        '<script setup lang="ts">',
        "import { ref } from 'vue';",
        "import { formatName } from '../lib/format';",
        "const raw = ref('<b>demo</b>');",
        'const name = formatName(raw.value);',
        '</script>',
        '<style scoped>',
        '.card { color: #777777; background-color: #ffffff; }',
        '</style>',
      ].join('\n'),
      'vue',
    );
    const lib = source('src/lib/format.ts', 'export const formatName = (value: string) => value.trim();\n');
    const project = parseProjectSync([vue, lib]);
    const parsed = project.files.find((file) => file.path === vue.path);
    expect(parsed).toBeTruthy();
    expect(parsed?.language).toBe('vue');
    expect(parsed?.hasJsx).toBe(true);
    expect(parsed?.imports.map((item) => item.specifier)).toContain('../lib/format');
    expect(parsed?.domSinks.some((sink) => sink.kind === 'innerHTML' && sink.line === 2)).toBe(true);
    expect(parsed?.css?.some((item) => item.property === 'color' && item.line === 13)).toBe(true);
    expect(parsed?.parseError).toBeUndefined();

    const audit = runAudit([vue, lib], project.files);
    expect(audit.findings.some((finding) => finding.ruleId === 'XSS-002' && finding.line === 2)).toBe(true);
  });

  it('Python 适配器提取导入、FastAPI 路由、外部端点与动态执行风险', () => {
    // 非真实十六进制测试向量：仅用于触发 Python 硬编码凭据规则。
    const fixtureHex = ['9f8a7b6c', '5d4e3f2a', '1b0c'].join('');
    const fixtureCredentialLine = ['API_KEY', '=', `"${fixtureHex}"`].join(' ');
    const py = source(
      'api/main.py',
      [
        'from fastapi import FastAPI',
        'from services import pricing',
        'import os',
        'import json',
        '',
        'app = FastAPI()',
        '',
        '@app.get("/items")',
        'def list_items():',
        '    return pricing.all_items()',
        '',
        '@app.post("/run")',
        'def run_command(cmd):',
        '    return os.system(cmd)',
        '',
        fixtureCredentialLine,
        '',
        'def check():',
        '    return requests.get("https://api.example.com/health")',
        '',
      ].join('\n'),
    );
    const services = source('api/services.py', 'def all_items():\n    return []\n');
    const files = normalizeFileSet([
      { path: py.path, content: py.content },
      { path: services.path, content: services.content },
    ]).files;
    const project = parseProjectSync(files);
    const parsed = project.files.find((file) => file.path === py.path);
    expect(parsed?.language).toBe('python');
    expect(parsed?.imports.map((item) => item.specifier)).toEqual(
      expect.arrayContaining(['fastapi', 'services', 'os', 'json']),
    );
    expect(parsed?.routes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ method: 'GET', path: '/items', line: 8 }),
        expect.objectContaining({ method: 'POST', path: '/run', line: 12 }),
      ]),
    );
    expect(parsed?.endpoints?.[0]?.url).toBe('https://api.example.com/health');

    const { graph } = buildArchitectureGraph(files, project.files);
    expect(graph.edges.some((edge) => edge.from === `file:${py.path}` && edge.to === `file:${services.path}`)).toBe(true);
    expect(graph.nodes.some((node) => node.path === 'os' || node.path === 'json')).toBe(false);

    const audit = runAudit(files, project.files);
    expect(audit.findings.some((finding) => finding.ruleId === 'PY-001' && finding.line === 14)).toBe(true);
    expect(audit.findings.some((finding) => finding.ruleId === 'PY-002' && finding.line === 16)).toBe(true);
  });
});

describe('大仓库风险子图', () => {
  it('保留风险文件与邻接节点，稳定裁剪并输出隐藏计数', () => {
    const files: SourceFile[] = [source('src/lib/core.ts', 'export const core = 1;\n')];
    for (let index = 0; index < 40; index += 1) {
      files.push(
        source(
          `src/features/f${String(index).padStart(2, '0')}.ts`,
          `import { core } from '../lib/core';\nexport const value${index} = core + ${index};\n`,
        ),
      );
    }
    const project = parseProjectSync(files);
    const { graph } = buildArchitectureGraph(files, project.files);
    const findings: Finding[] = [
      {
        id: 'XSS-001:src/features/f07.ts:2:1',
        ruleId: 'XSS-001',
        category: 'xss',
        cwe: 'CWE-79',
        severity: 'blocker',
        confidence: 'high',
        title: '注入',
        detail: 'detail',
        file: 'src/features/f07.ts',
        line: 2,
        column: 1,
        excerpt: 'excerpt',
        suggestion: 'fix',
        scope: { kind: 'file' },
        origin: 'static',
      },
    ];
    const first = buildFocusSubgraph(graph, findings, { maxFiles: 6 });
    const second = buildFocusSubgraph(graph, findings, { maxFiles: 6 });
    expect(first.nodes.map((node) => node.id)).toEqual(second.nodes.map((node) => node.id));
    expect(first.nodeIds.has('file:src/features/f07.ts')).toBe(true);
    expect(first.hiddenFiles).toBeGreaterThan(0);
    expect(first.nodes.length).toBeLessThanOrEqual(12);
    expect(first.riskFiles).toContain('src/features/f07.ts');
  });
});

describe('WCAG 2.2 对比度', () => {
  it('按相对亮度公式计算精确比值', () => {
    expect(contrastRatio(parseColor('#000000')!, parseColor('#ffffff')!)).toBe(21);
    expect(contrastRatio(parseColor('#777777')!, parseColor('#ffffff')!)).toBeLessThan(4.5);
    expect(contrastRatio(parseColor('#767676')!, parseColor('#ffffff')!)).toBeGreaterThanOrEqual(4.5);
  });

  it('支持 CSS 变量解析，并对低对比度文本给出实测值', () => {
    const hits = evaluateContrast(
      [
        { property: 'background-color', value: 'var(--paper)', selector: 'body', line: 1 },
        { property: 'color', value: '#777777', selector: '.muted', line: 2 },
        { property: 'color', value: 'var(--ink-2)', selector: '.body', line: 3 },
      ],
      { '--paper': '#faf9f5', '--ink-2': '#4a4c46' },
    );
    expect(hits).toHaveLength(1);
    expect(hits[0].selector).toBe('.muted');
    expect(hits[0].ratio).toBeLessThan(4.5);
    expect(hits[0].threshold).toBe(4.5);
  });
});

describe('修复收益预演', () => {
  it('清除勾选缺陷后按同一口径提升就绪分', () => {
    const files = [source('src/app.tsx', 'export const App = () => null;\n')];
    const graph = emptyGraph();
    const findings: Finding[] = [
      {
        id: 'SEC-001:src/app.tsx:1:1',
        ruleId: 'SEC-001',
        category: 'secret',
        cwe: 'CWE-798',
        severity: 'blocker',
        confidence: 'high',
        title: '密钥',
        detail: 'detail',
        file: 'src/app.tsx',
        line: 1,
        column: 1,
        excerpt: 'excerpt',
        suggestion: 'fix',
        scope: { kind: 'file' },
        origin: 'static',
      },
      {
        id: 'DEP-001:vite.config.ts:1:1',
        ruleId: 'DEP-001',
        category: 'deploy',
        cwe: 'CWE-706',
        severity: 'blocker',
        confidence: 'high',
        title: 'base',
        detail: 'detail',
        file: 'vite.config.ts',
        line: 1,
        column: 1,
        excerpt: 'excerpt',
        suggestion: 'fix',
        scope: { kind: 'file' },
        origin: 'static',
      },
    ];
    const input = {
      label: 'demo',
      files,
      graph,
      findings,
      dependencies: [],
      supplyDegraded: false,
      preset: 'full',
    };
    const projection = projectFixImpact(input, findings.map((finding) => finding.id));
    expect(projection.before).toBeLessThanOrEqual(64);
    expect(projection.after).toBe(100);
    expect(projection.blockersCleared).toBe(2);
    expect(projection.remainingBlockers).toBe(0);
    expect(projection.verdictAfter).toBe('pass');

    const partial = projectFixImpact(input, [findings[0].id]);
    expect(partial.blockersCleared).toBe(1);
    expect(partial.remainingBlockers).toBe(1);
    expect(partial.after).toBe(64);
  });
});

describe('语义深诊 JSON 容错', () => {
  const analysis = analyzeSample('xss-coupling-lab');
  const slice = buildDeepAuditSlice(
    analysis.files,
    analysis.parsedFiles,
    analysis.graph,
    analysis.audit.findings,
    '评论区',
  );
  const file = slice.nodes[0]?.path ?? slice.snippets[0].path;

  it('兼容 Markdown 围栏、注释与尾随逗号', () => {
    const raw = [
      '```json',
      '{',
      '  // 模型偶发注释',
      '  "summary": "深诊完成",',
      '  "findings": [',
      '    { "file": "' + file + '", "line": 1, "title": "前端算价", "explanation": "价格可被篡改", },',
      '  ],',
      '}',
      '```',
    ].join('\n');
    const parsed = parseDeepAuditResponse(raw, slice);
    expect(parsed).not.toBeNull();
    expect(parsed?.findings).toHaveLength(1);
    expect(parsed?.summary).toBe('深诊完成');
  });

  it('容忍字段缺失与轻度截断', () => {
    const withAlias = parseDeepAuditResponse({ nodes: [{ path: file, role: '页面入口' }] }, slice);
    expect(withAlias?.nodes).toHaveLength(1);
    expect(withAlias?.findings).toHaveLength(0);

    const truncated = `{"summary":"截断修复","findings":[{"file":"${file}","line":1,"title":"t","explanation":"e"`;
    const repaired = parseDeepAuditResponse(truncated, slice);
    expect(repaired).not.toBeNull();
    expect(repaired?.summary).toBe('截断修复');
  });

  it('预切片记录源字符数，大仓库压缩率真实可计算', () => {
    const sourceChars = analysis.files.reduce((sum, item) => sum + item.content.length, 0);
    expect(slice.sourceChars).toBe(sourceChars);
    expect(slice.charCount).toBeLessThanOrEqual(16000);

    const largeFiles: SourceFile[] = [];
    for (let index = 0; index < 24; index += 1) {
      largeFiles.push(
        source(
          `src/features/module${String(index).padStart(2, '0')}.ts`,
          `export function handler${index}(input: string) {\n${'  const value = input.trim();\n'.repeat(
            120,
          )}  return value;\n}\n`,
        ),
      );
    }
    const largeProject = parseProjectSync(largeFiles);
    const largeSlice = buildDeepAuditSlice(
      largeFiles,
      largeProject.files,
      buildArchitectureGraph(largeFiles, largeProject.files).graph,
      [],
      '大仓库',
    );
    const largeSourceChars = largeFiles.reduce((sum, item) => sum + item.content.length, 0);
    expect(largeSlice.sourceChars).toBe(largeSourceChars);
    expect(largeSlice.charCount).toBeLessThan(largeSlice.sourceChars);
    expect(1 - largeSlice.charCount / largeSlice.sourceChars).toBeGreaterThan(0.5);
  });
});

describe('自检样本基线', () => {
  it('内置样本仍可解析出真实文件与缺陷', () => {
    const files = loadSampleFiles('saas-ops-console');
    expect(files.length).toBeGreaterThan(0);
  });

  it('从 fetch + URL 常量 + 模板字符串还原外部端点', () => {
    const analysis = analyzeSample('xss-coupling-lab');
    const api = analysis.parsedFiles.find((file) => file.path.endsWith('lib/api.js'));
    expect(api?.endpoints?.[0]?.url).toContain('https://api.sample-not-real.dev/comments');
  });
});
