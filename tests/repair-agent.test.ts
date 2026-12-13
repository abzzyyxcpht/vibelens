import { describe, expect, it } from 'vitest';
import {
  applyValidatedPatches,
  extractPatchesFromReply,
  runDeterministicRepairAgent,
  validateAgentPatch,
} from '../src/core/agent/patchEngine';
import { REPAIR_AGENTS } from '../src/core/agent/personas';
import {
  buildCombinedUnifiedPatch,
  buildRealToolTrace,
  buildSplitDiffPairs,
  computeAgentContextBudget,
  computeInlineDiffSegments,
  extractActiveMention,
  filterAttachFiles,
  filterSlashCommands,
  renderAgentSessionMarkdown,
} from '../src/core/agent/workbench';
import { buildFixPreview } from '../src/core/compiler/fixPreview';
import {
  defaultModelConfig,
  isProviderReady,
  normalizeEndpointUrl,
  PROVIDER_PRESETS,
} from '../src/core/agent/providers';
import { handleAgentChat } from '../server/agentChatHandler';
import { analyzeSample } from './helpers';

describe('多模型供应商配置与端点归一化', () => {
  it('对主流 OpenAI 兼容与 Anthropic 端点正确归一化且不重复拼接路径', () => {
    expect(normalizeEndpointUrl('https://api.deepseek.com', 'openai')).toBe(
      'https://api.deepseek.com/v1/chat/completions',
    );
    expect(normalizeEndpointUrl('https://api.deepseek.com/v1/', 'openai')).toBe(
      'https://api.deepseek.com/v1/chat/completions',
    );
    expect(normalizeEndpointUrl('https://api.deepseek.com/v1/chat/completions', 'openai')).toBe(
      'https://api.deepseek.com/v1/chat/completions',
    );
    expect(normalizeEndpointUrl('https://ark.cn-beijing.volces.com/api/v3', 'openai')).toBe(
      'https://ark.cn-beijing.volces.com/api/v3/chat/completions',
    );
    expect(normalizeEndpointUrl('https://dashscope.aliyuncs.com/compatible-mode/v1', 'openai')).toBe(
      'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
    );
    expect(normalizeEndpointUrl('https://open.bigmodel.cn/api/paas/v4', 'openai')).toBe(
      'https://open.bigmodel.cn/api/paas/v4/chat/completions',
    );
    expect(normalizeEndpointUrl('https://generativelanguage.googleapis.com/v1beta/openai', 'openai')).toBe(
      'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    );
    expect(normalizeEndpointUrl('https://api.anthropic.com/v1', 'anthropic')).toBe(
      'https://api.anthropic.com/v1/messages',
    );
    expect(normalizeEndpointUrl('https://api.anthropic.com/v1/messages', 'anthropic')).toBe(
      'https://api.anthropic.com/v1/messages',
    );
  });

  it('内置供应商预设完整，Ollama 免密钥就绪、云端供应商需密钥就绪', () => {
    expect(PROVIDER_PRESETS.length).toBeGreaterThanOrEqual(12);
    expect(REPAIR_AGENTS).toHaveLength(4);

    const ollama = defaultModelConfig('ollama');
    expect(isProviderReady(ollama)).toBe(true);

    const deepseek = defaultModelConfig('deepseek');
    expect(isProviderReady(deepseek)).toBe(false);
    expect(isProviderReady({ ...deepseek, apiKey: 'sk-sample-key' })).toBe(true);
  });

  it('同源中继拒绝内网与云元数据 SSRF 地址', async () => {
    const req = new Request('http://127.0.0.1/api/agent-chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        protocol: 'openai',
        baseUrl: 'https://169.254.169.254/latest/meta-data',
        model: 'test',
        messages: [{ role: 'user', content: 'hi' }],
      }),
    });
    const res = await handleAgentChat(req);
    expect(res.status).toBe(400);
    const body = (await res.json()) as { ok: boolean; message: string };
    expect(body.ok).toBe(false);
    expect(body.message).toContain('禁止访问');
  });
});

describe('智能体补丁护栏防火墙与可视化修复引擎', () => {
  it('拦截冻结文件越界、超出靶点、引入新风险补丁，并容错行号偏移后安全应用', () => {
    const analysis = analyzeSample('xss-coupling-lab');
    const targetFile = analysis.files.find((f) => f.path === 'src/features/comments/CommentBoard.jsx')!;
    const lines = targetFile.content.split(/\r?\n/);
    const xssLineIdx = lines.findIndex((row) => row.includes('dangerouslySetInnerHTML'));
    expect(xssLineIdx).toBeGreaterThan(0);

    const ctx = {
      files: analysis.files,
      allowedTargets: new Set(['src/features/comments/CommentBoard.jsx']),
      frozenPaths: new Set(['src/state/session.js']),
    };

    // 1. 冻结文件越界拦截
    const frozenPatch = validateAgentPatch(
      {
        file: 'src/state/session.js',
        line: 1,
        original: 'import',
        replacement: '// mutated',
      },
      ctx,
      0,
    );
    expect(frozenPatch.status).toBe('blocked-frozen');

    // 2. 二次安全审计拦截（AI 补丁引入 eval）
    const unsafePatch = validateAgentPatch(
      {
        file: 'src/features/comments/CommentBoard.jsx',
        line: xssLineIdx + 1,
        original: lines[xssLineIdx],
        replacement: 'eval(preview)',
      },
      ctx,
      1,
    );
    expect(unsafePatch.status).toBe('blocked-unsafe');

    // 3. 容错 ±6 行偏移并安全通过护栏 + 原子应用
    const safePatch = validateAgentPatch(
      {
        file: 'src/features/comments/CommentBoard.jsx',
        line: xssLineIdx + 3, // 故意偏移 2 行测试容错
        original: lines[xssLineIdx],
        replacement: '      <div>{preview}</div>',
        title: '改用文本节点渲染',
        ruleId: 'XSS-001',
      },
      ctx,
      2,
    );
    expect(safePatch.status).toBe('safe');
    expect(safePatch.line).toBe(xssLineIdx + 1);
    expect(safePatch.diffRows.some((r) => r.kind === 'del')).toBe(true);
    expect(safePatch.diffRows.some((r) => r.kind === 'add')).toBe(true);

    const applied = applyValidatedPatches(analysis.files, [frozenPatch, unsafePatch, safePatch]);
    expect(applied.appliedCount).toBe(1);
    expect(applied.touchedPaths).toEqual(['src/features/comments/CommentBoard.jsx']);
    const updated = applied.nextFiles.find((f) => f.path === 'src/features/comments/CommentBoard.jsx')!;
    expect(updated.content).not.toContain('dangerouslySetInnerHTML');
    expect(updated.content).toContain('<div>{preview}</div>');
  });

  it('从外部 LLM 文本中提取结构化补丁块，并在离线模式下由确定性引擎产出可视化补丁与拆环建议', () => {
    const reply = [
      '建议移除原始 HTML 注入。',
      '```vibelens-patch',
      '{"patches":[{"file":"a.jsx","line":3,"original":"<div/>","replacement":"<span>ok</span>","title":"修复"}]}',
      '```',
    ].join('\n');
    const extracted = extractPatchesFromReply(reply);
    expect(extracted.patches).toHaveLength(1);
    expect(extracted.patches[0].file).toBe('a.jsx');
    expect(extracted.cleanText).toContain('建议移除原始 HTML 注入');

    const analysis = analyzeSample('xss-coupling-lab');
    const res = runDeterministicRepairAgent({
      agentId: 'surgeon',
      userPrompt: '生成当前风险可视化补丁',
      selectedFindings: analysis.audit.findings.filter((f) => f.severity === 'blocker'),
      allFindings: analysis.audit.findings,
      files: analysis.files,
      graph: analysis.graph,
      allowedTargets: new Set(),
      frozenPaths: new Set(),
    });
    expect(res.patches.some((p) => p.status === 'safe')).toBe(true);

    const archRes = runDeterministicRepairAgent({
      agentId: 'architect',
      userPrompt: '分析当前循环依赖',
      selectedFindings: [],
      allFindings: analysis.audit.findings,
      files: analysis.files,
      graph: analysis.graph,
      allowedTargets: new Set(),
      frozenPaths: new Set(),
    });
    expect(archRes.text).toContain('优先拆环边');
  });

  it('支持双栏分屏 Diff 转换、标准 .patch 导出、斜杠命令筛选与真实工具轨迹生成', () => {
    const analysis = analyzeSample('xss-coupling-lab');
    const res = runDeterministicRepairAgent({
      agentId: 'surgeon',
      userPrompt: '/fix',
      selectedFindings: analysis.audit.findings.filter((f) => f.severity === 'blocker'),
      allFindings: analysis.audit.findings,
      files: analysis.files,
      graph: analysis.graph,
      allowedTargets: new Set(),
      frozenPaths: new Set(),
    });
    const safe = res.patches.filter((item) => item.status === 'safe');
    expect(safe.length).toBeGreaterThan(0);

    const splitPairs = buildSplitDiffPairs(safe[0].diffRows);
    expect(splitPairs.some((p) => p.leftKind === 'del' && p.rightKind === 'add')).toBe(true);

    const unifiedPatch = buildCombinedUnifiedPatch(safe);
    expect(unifiedPatch).toContain('--- a/');
    expect(unifiedPatch).toContain('+++ b/');

    const budget = computeAgentContextBudget({
      files: analysis.files,
      selectedFindings: analysis.audit.findings.slice(0, 2),
      attachedPaths: ['src/lib/api.js'],
      targetPaths: ['src/features/comments/CommentBoard.jsx'],
    });
    expect(budget.activeTokens).toBeGreaterThan(0);
    expect(budget.fullTokens).toBeGreaterThan(0);

    const steps = buildRealToolTrace({
      graph: analysis.graph,
      filesCount: analysis.files.length,
      selectedFindings: analysis.audit.findings.slice(0, 2),
      targetCount: 1,
      frozenCount: 8,
      patches: res.patches,
      execMode: 'review',
    });
    expect(steps.map((s) => s.tool)).toEqual(['inspect_ast_graph', 'trace_blast_radius', 'guardrail_firewall']);

    expect(filterSlashCommands('/').length).toBeGreaterThanOrEqual(8);
    expect(filterSlashCommands('/fix')[0]?.command).toBe('/fix');
    expect(filterSlashCommands('/clear')[0]?.actionId).toBe('clear-session');
    expect(filterSlashCommands('hello')).toEqual([]);
  });

  it('支持字符级行内差异、@文件行内联想、会话 Markdown 审计导出与 Vue v-html 守界补丁', () => {
    const intra = computeInlineDiffSegments(
      'requests.get(url, verify=False)',
      'requests.get(url, verify=True)',
    );
    expect(intra.before.find((s) => s.changed)?.text).toBe('False');
    expect(intra.after.find((s) => s.changed)?.text).toBe('True');

    const mention = extractActiveMention('请检查 @Comm');
    expect(mention).toEqual({ query: 'Comm', start: 4 });
    expect(extractActiveMention('mail@example.com')).toBeNull();

    const analysis = analyzeSample('xss-coupling-lab');
    const matchedFiles = filterAttachFiles(analysis.files, 'comm', [], 5);
    expect(matchedFiles[0]?.path).toBe('src/features/comments/CommentBoard.jsx');

    const res = runDeterministicRepairAgent({
      agentId: 'surgeon',
      userPrompt: '/fix',
      selectedFindings: analysis.audit.findings.filter((f) => f.severity === 'blocker'),
      allFindings: analysis.audit.findings,
      files: analysis.files,
      graph: analysis.graph,
      allowedTargets: new Set(),
      frozenPaths: new Set(),
    });
    const sessionMd = renderAgentSessionMarkdown({
      projectLabel: 'xss-coupling-lab',
      providerLabel: '内置确定性修复引擎',
      targetPaths: ['src/features/comments/CommentBoard.jsx'],
      frozenPaths: ['src/state/session.js'],
      turns: [{ role: 'assistant', who: '安全手术官', text: res.text }],
      patches: res.patches,
    });
    expect(sessionMd).toContain('# 码镜 VibeLens · 智能体修复审计记录');
    expect(sessionMd).toContain('```diff');

    // Vue v-html 确定性最小补丁与防火墙拦截
    const vueFile = {
      path: 'src/components/Notice.vue',
      content: '<template>\n  <div v-html="notice"></div>\n</template>\n',
      language: 'vue' as const,
      bytes: 52,
      loc: 3,
    };
    const vuePreview = buildFixPreview(
      {
        id: 'f-vue',
        ruleId: 'XSS-002',
        category: 'xss',
        severity: 'blocker',
        confidence: 'high',
        origin: 'rule',
        cwe: 'CWE-79',
        title: 'Vue 原始 HTML 注入',
        detail: 'v-html 存在 XSS 风险',
        suggestion: '改为 v-text',
        file: vueFile.path,
        line: 2,
        column: 3,
        excerpt: '<div v-html="notice"></div>',
        scope: { kind: 'file' },
      },
      [vueFile],
    );
    expect(vuePreview?.patch.replacement).toContain('v-text="notice"');

    const unsafeVue = validateAgentPatch(
      {
        file: vueFile.path,
        line: 2,
        original: '  <div v-html="notice"></div>',
        replacement: '  <span v-html="raw"></span>',
      },
      { files: [vueFile], allowedTargets: new Set([vueFile.path]), frozenPaths: new Set() },
      0,
    );
    expect(unsafeVue.status).toBe('blocked-unsafe');
  });
});
