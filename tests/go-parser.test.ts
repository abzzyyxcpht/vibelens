import { describe, expect, it } from 'vitest';
import { analyzeSync } from '../src/core/analyze';
import { applyFixPreviews, buildFixPreview } from '../src/core/compiler/fixPreview';
import { aggregateBlastRadius } from '../src/core/graph/blastRadius';
import { normalizeFileSet } from '../src/core/ingest/fileFilter';
import { loadSampleFiles, makeFiles } from './helpers';

describe('Go 语言解析器、go.mod 供应链与 Go 安全规则', () => {
  it('解析 go.mod、本地模块导入、标准库过滤、HTTP 路由与 Go 规则', () => {
    const normalized = normalizeFileSet(
      [
        {
          path: 'go.mod',
          content: [
            'module github.com/acme/campus-api',
            '',
            'go 1.22',
            '',
            'require (',
            '  github.com/gin-gonic/gin v1.9.1',
            '  gorm.io/gorm v1.25.5',
            ')',
          ].join('\n'),
        },
        {
          path: 'go.sum',
          content: 'github.com/gin-gonic/gin v1.9.1 h1:deadbeef',
        },
        {
          path: 'internal/auth/auth_test.go',
          content: 'package auth\nfunc TestIgnore() {}',
        },
        {
          path: 'cmd/server/main.go',
          content: [
            'package main',
            'import (',
            '  "fmt"',
            '  "net/http"',
            '  "github.com/gin-gonic/gin"',
            '  "github.com/acme/campus-api/internal/auth"',
            ')',
            'func main() {',
            '  r := gin.Default()',
            '  r.GET("/api/health", auth.Check)',
            '  http.Get("https://api.example.com/status")',
            '  fmt.Println("ready")',
            '}',
          ].join('\n'),
        },
        {
          path: 'internal/auth/auth.go',
          content: [
            'package auth',
            'import (',
            '  "crypto/tls"',
            '  "html/template"',
            '  "os/exec"',
            ')',
            'var apiKey = "sk-live-GoSecret9876543210ABCD"',
            'func Check() {',
            '  _ = &tls.Config{InsecureSkipVerify: true}',
            '  _ = exec.Command("sh", "-c", "ls " + userInput)',
            '  _ = template.HTML(userInput)',
            '}',
          ].join('\n'),
        },
      ],
      { stripRoot: false },
    );

    // go.sum 与 *_test.go 必须被过滤
    expect(normalized.files.map((item) => item.path).sort()).toEqual([
      'cmd/server/main.go',
      'go.mod',
      'internal/auth/auth.go',
    ]);

    const analysis = analyzeSync(normalized.files);
    expect(analysis.parseErrors).toEqual([]);

    // 供应链：go.mod 解析为 Go 生态依赖
    expect(analysis.dependencies.map((item) => `${item.ecosystem}:${item.name}@${item.version}`)).toEqual([
      'Go:github.com/gin-gonic/gin@v1.9.1',
      'Go:gorm.io/gorm@v1.25.5',
    ]);

    // 依赖图：main.go -> internal/auth/auth.go，标准库 fmt / net/http 不成为外部包节点
    const localEdge = analysis.graph.edges.find(
      (edge) => edge.from === 'file:cmd/server/main.go' && edge.to === 'file:internal/auth/auth.go',
    );
    expect(localEdge).toBeDefined();
    expect(analysis.graph.nodes.some((node) => node.path === 'fmt' || node.path === 'net/http')).toBe(false);
    expect(analysis.graph.nodes.some((node) => node.id === 'pkg:github.com/gin-gonic/gin')).toBe(true);
    expect(analysis.graph.entryPaths).toContain('cmd/server/main.go');

    // 路由与端点提取
    const mainParsed = analysis.parsedFiles.find((file) => file.path === 'cmd/server/main.go');
    expect(mainParsed?.routes?.some((route) => route.method === 'GET' && route.path === '/api/health')).toBe(true);
    expect(mainParsed?.endpoints?.some((ep) => ep.url === 'https://api.example.com/status')).toBe(true);

    // Go 安全规则 GO-001 / GO-002 精确命中
    const rules = analysis.audit.findings.map((item) => `${item.ruleId}:${item.line}`).sort();
    expect(rules).toContain('GO-001:10');
    expect(rules).toContain('GO-001:11');
    expect(rules).toContain('GO-002:7');
    expect(rules).toContain('GO-002:9');
  });

  it('Go 安全的 exec.Command 与合法 TLS 不触发误报', () => {
    const files = makeFiles([
      {
        path: 'main.go',
        content: [
          'package main',
          'import "os/exec"',
          'func Run(arg string) {',
          '  _ = exec.Command("git", "status", arg)',
          '}',
        ].join('\n'),
      },
    ]);
    const analysis = analyzeSync(files);
    expect(analysis.audit.findings.filter((item) => item.ruleId.startsWith('GO-'))).toEqual([]);
  });

  it('内置样本 ai-research-backend 完整覆盖 Python AI + Go 网关与沙盒试修闭环', () => {
    const files = loadSampleFiles('ai-research-backend');
    const before = analyzeSync(files);
    expect(before.parseErrors).toEqual([]);
    expect(before.graph.unresolved).toEqual([]);
    expect(before.dependencies.some((dep) => dep.ecosystem === 'PyPI' && dep.name === 'torch')).toBe(true);
    expect(before.dependencies.some((dep) => dep.ecosystem === 'Go' && dep.name === 'github.com/gin-gonic/gin')).toBe(
      true,
    );

    const ruleIds = new Set(before.audit.findings.map((item) => item.ruleId));
    for (const id of ['SEC-008', 'SEC-009', 'SEC-010', 'PY-002', 'PY-003', 'PY-004', 'GO-001', 'GO-002']) {
      expect(ruleIds.has(id)).toBe(true);
    }

    const patchable = before.audit.findings.filter((item) => buildFixPreview(item, files) !== null);
    expect(patchable.length).toBeGreaterThanOrEqual(5);
    const scope = aggregateBlastRadius(patchable, before.graph, files);
    const previews = patchable
      .map((item) => buildFixPreview(item, files))
      .filter((item): item is NonNullable<typeof item> => item !== null);
    const applied = applyFixPreviews(files, previews, new Set(scope.targets.map((item) => item.path)));
    expect(applied.applied.length).toBe(previews.length);

    const after = analyzeSync(applied.files);
    expect(after.parseErrors).toEqual([]);
    expect(after.audit.findings.length).toBeLessThan(before.audit.findings.length);
    // PY-003 (yaml.load & torch.load) 与 PY-004 与 GO-002 经沙盒试修后应清零
    expect(after.audit.findings.some((item) => item.ruleId === 'PY-003')).toBe(false);
    expect(after.audit.findings.some((item) => item.ruleId === 'PY-004')).toBe(false);
    expect(after.audit.findings.some((item) => item.ruleId === 'GO-002')).toBe(false);
  });
});
