import { describe, expect, it } from 'vitest';
import { analyzeSync } from '../src/core/analyze';
import { normalizeFileSet } from '../src/core/ingest/fileFilter';
import { makeFiles } from './helpers';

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
});
