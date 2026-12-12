import { describe, expect, it } from 'vitest';
import { buildFixPreview, applyFixPreviews } from '../src/core/compiler/fixPreview';
import { renderPassportSummary } from '../src/core/health/passport';
import { buildHealthPassport, computeHealthSnapshot } from '../src/core/health/metrics';
import { analyzeSync } from '../src/core/analyze';
import { makeFiles } from './helpers';

describe('风险补丁与可分享的审计摘要', () => {
  it('补丁保留原始缩进、逐行换行符和末行没有换行的事实', () => {
    const files = makeFiles([{ path: 'index.html', content: '<!doctype html>\r\n<title>本地</title>\n  <script src="/app.js"></script>' }]);
    const finding = analyzeSync(files).audit.findings.find(item => item.ruleId === 'DEP-002')!;
    const preview = buildFixPreview(finding, files)!;
    expect(preview.diff).toContain(' <!doctype html>\r\n <title>本地</title>\n-  <script');
    expect(preview.diff).toContain('\\ No newline at end of file\n+  <script');
    expect(preview.diff.endsWith('\\ No newline at end of file\n')).toBe(true);
    expect(applyFixPreviews(files, [preview], new Set(['index.html'])).files[0].content).toBe(files[0].content.replace('"/app.js"', '"./app.js"'));
    expect(buildFixPreview({ ...finding, origin: 'semantic' }, files)).toBeNull();
  });

  it('私有环境变量不会通过前端构建注入', () => {
    const files = makeFiles([{ path: 'src/context.ts', content: 'export const service = process.env.PRIVATE_API_TOKEN;' }]);
    const finding = analyzeSync(files).audit.findings.find(item => item.ruleId === 'DEP-004')!;
    expect(buildFixPreview(finding, files)).toBeNull();
    const privateLiteral = 'fixture-only-private-value';
    const client = makeFiles([{ path: finding.file, content: `export const serviceKey = '${privateLiteral}';` }]);
    expect(buildFixPreview({ ...finding, category: 'secret', scope: { kind: 'literal', literal: privateLiteral } }, client)).toBeNull();
  });

  it('普通最新版不能冒充已核实的安全版本，也不会删除导致清单无效的整行', () => {
    const files = makeFiles([{ path: 'package.json', content: '{\n  "dependencies": {\n    "one": "1.0.0",\n    "two": "1.0.0"\n  }\n}' }]);
    const sample = makeFiles([{ path: 'src/context.ts', content: 'export const service = process.env.API_URL;' }]);
    const base = analyzeSync(sample).audit.findings.find(item => item.ruleId === 'DEP-004')!;
    const finding = { ...base, origin: 'supply' as const, category: 'dependency' as const, file: 'package.json', line: 4,
      scope: { kind: 'package' as const, packageName: 'two' },
      supply: { packageName: 'two', ecosystem: 'npm' as const, requestedVersion: '1.0.0', latestVersion: '2.0.0', licenses: [], vulnerabilities: [], reasons: [] } };
    expect(buildFixPreview(finding, files)).toBeNull();
    expect(buildFixPreview({ ...finding, scope: { ...finding.scope, packageFix: 'remove' } }, files)).toBeNull();
    expect(buildFixPreview({ ...finding, supply: { ...finding.supply, safeVersion: '1.1.0' } }, files)?.patch.replacement).toContain('"two": "1.1.0"');
  });

  it('README 摘要携带扫描范围、时间与供应链降级说明，项目名不产生额外 Markdown', () => {
    const files = makeFiles([{ path: 'index.html', content: '<title>本地</title>' }]);
    const analysis = analyzeSync(files);
    const snapshot = computeHealthSnapshot({ files, graph: analysis.graph, findings: [], dependencies: [], label: '审查\n[示例](demo)', preset: 'security', supplyDegraded: true });
    const summary = renderPassportSummary(buildHealthPassport(snapshot), snapshot.preset, snapshot.supplyDegraded);
    expect(summary.split('\n')).toHaveLength(3);
    expect(summary).toContain('安全规则');
    expect(summary).toContain('供应链核验降级');
    expect(summary).toContain(snapshot.capturedAt);
    expect(summary).toContain('\\[示例\\]');
  });
});
