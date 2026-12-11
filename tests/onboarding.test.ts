import { describe, expect, it } from 'vitest';
import { buildOnboardingBrief, renderOnboardingMarkdown } from '../src/core/health/onboarding';
import { analyzeSample } from './helpers';

describe('代码导读图谱（onboarding）与 ARCHITECTURE.md 导出', () => {
  it('在 ai-research-backend 样本中生成确定性阅读顺序、Python/Go 路由与多生态清单', () => {
    const analysis = analyzeSample('ai-research-backend');
    const brief = buildOnboardingBrief({
      label: '科研实验 · AI 推理与 Go 网关',
      files: analysis.files,
      parsed: analysis.parsedFiles,
      graph: analysis.graph,
      dependencies: analysis.dependencies,
      findings: analysis.audit.findings,
    });

    expect(brief.readingOrder.length).toBeGreaterThanOrEqual(4);
    expect(brief.readingOrder.length).toBeLessThanOrEqual(6);
    // 首位必须是应用入口（main.py 或 main.go）
    expect(brief.readingOrder[0].role).toBe('应用入口');
    expect(['app/main.py', 'cmd/gateway/main.go']).toContain(brief.readingOrder[0].path);
    // 必须提取出 FastAPI 与 Gin 的真实 HTTP 路由
    expect(brief.routes.some((route) => route.path === '/api/predict' && route.method === 'POST')).toBe(true);
    expect(brief.routes.some((route) => route.path === '/gateway/fetch' && route.method === 'GET')).toBe(true);
    // 覆盖 PyPI 与 Go 双生态
    expect(brief.ecosystems.map((item) => item.ecosystem)).toEqual(['PyPI', 'Go']);

    const md = renderOnboardingMarkdown(brief);
    expect(md).toContain('# 科研实验 · AI 推理与 Go 网关 — 架构导读说明书');
    expect(md).toContain('## 1. 推荐源码阅读顺序');
    expect(md).toContain('/api/predict');
    expect(md).toContain('/gateway/fetch');
    // 确定性：再次调用逐字节一致
    expect(renderOnboardingMarkdown(brief)).toBe(md);
  });

  it('在存在循环依赖的 xss-coupling-lab 样本中附带拆环指引与外部端点', () => {
    const analysis = analyzeSample('xss-coupling-lab');
    const brief = buildOnboardingBrief({
      label: '评论区 · 注入与循环耦合',
      files: analysis.files,
      parsed: analysis.parsedFiles,
      graph: analysis.graph,
      dependencies: analysis.dependencies,
      findings: analysis.audit.findings,
    });

    expect(brief.cycles).toBe(1);
    expect(brief.cycleBreaks.length).toBe(1);
    expect(brief.endpoints.some((ep) => ep.url.includes('api.sample-not-real.dev'))).toBe(true);
    const md = renderOnboardingMarkdown(brief);
    expect(md).toContain('## 5. 循环依赖与解耦指引');
    expect(md).toContain(brief.cycleBreaks[0].fromPath);
  });
});
