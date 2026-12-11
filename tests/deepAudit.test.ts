import { describe, expect, it } from 'vitest';
import { buildDeepAuditSlice } from '../src/core/deepAudit/slice';
import { parseDeepAuditResponse, validateDeepAuditSlice } from '../src/core/deepAudit/schema';
import { analyzeSample } from './helpers';

describe('AST pre-slice compression', () => {
  it('keeps the request small, deterministic and free of raw secrets', () => {
    const analysis = analyzeSample('saas-ops-console');
    const first = buildDeepAuditSlice(
      analysis.files,
      analysis.parsedFiles,
      analysis.graph,
      analysis.audit.findings,
      'SaaS 运营台',
    );
    const second = buildDeepAuditSlice(
      analysis.files,
      analysis.parsedFiles,
      analysis.graph,
      analysis.audit.findings,
      'SaaS 运营台',
    );
    expect(first.fingerprint).toBe(second.fingerprint);
    expect(first.charCount).toBeLessThanOrEqual(16000);
    expect(first.estimatedTokens).toBeLessThanOrEqual(4000);
    expect(first.nodes.length).toBeLessThanOrEqual(32);
    expect(first.snippets.length).toBeLessThanOrEqual(6);
    expect(first.entries.length).toBeLessThanOrEqual(2);
    expect(first.charCount).toBeLessThanOrEqual(12000);

    const serialized = JSON.stringify(first);
    expect(first.entries).toEqual([]);
    expect(first.snippets).toEqual([]);
    expect(first.nodes.every((node) => !node.exports.length && !node.packages.length)).toBe(true);
    for (const file of analysis.files) {
      for (const line of file.content.split('\n').map((value) => value.trim()).filter((value) => value.length > 24)) {
        expect(serialized).not.toContain(line);
      }
    }
    for (const finding of analysis.audit.findings) {
      if (finding.category !== 'secret' || !finding.scope.literal) continue;
      expect(serialized.includes(finding.scope.literal)).toBe(false);
    }
    expect(validateDeepAuditSlice(first)).not.toBeNull();
    expect(validateDeepAuditSlice({ ...first, snippets: [{ content: 'private source' }] })).toBeNull();
  });

  it('rejects unknown files, clamps lines and normalizes malformed CWE', () => {
    const analysis = analyzeSample('xss-coupling-lab');
    const slice = buildDeepAuditSlice(
      analysis.files,
      analysis.parsedFiles,
      analysis.graph,
      analysis.audit.findings,
      '评论区',
    );
    const file = slice.nodes[0]?.path ?? slice.snippets[0]?.path;
    expect(file).toBeTruthy();
    const parsed = parseDeepAuditResponse(
      {
        summary: '深诊完成',
        nodes: [{ file, role: '页面入口，负责渲染评论列表' }, { file: 'not-exist.js', role: '伪造文件' }],
        findings: [
          {
            file,
            line: 9999,
            cwe: 'BAD-CWE',
            severity: 'blocker',
            title: '前端直接提交价格',
            explanation: '价格在前端计算后直接提交，服务端未复核。',
            fix: '把价格计算与校验移到服务端。',
            confidence: 'high',
          },
          { file: 'not-exist.js', line: 1, title: '伪造' },
        ],
        contractHints: ['在服务端重新计算价格'],
        skillMarkdown: '# 项目 Skill\n\n- 暖白纸面，2px 圆角',
      },
      slice,
    );
    expect(parsed).not.toBeNull();
    expect(parsed?.nodes).toHaveLength(1);
    expect(parsed?.findings).toHaveLength(1);
    expect(parsed?.findings[0].line).toBeLessThan(9999);
    expect(parsed?.findings[0].cwe).toBe('CWE-1059');
    expect(parsed?.skillMarkdown.startsWith('# 项目 Skill')).toBe(true);
  });
});
