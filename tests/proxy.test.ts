import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildDeepAuditSlice } from '../src/core/deepAudit/slice';
import { probeEndpoint } from '../src/core/providers/endpointProbe';
import { handleDeepAudit } from '../server/deepAuditHandler';
import { analyzeSample } from './helpers';

const analysis = analyzeSample('xss-coupling-lab');
const slice = buildDeepAuditSlice(
  analysis.files,
  analysis.parsedFiles,
  analysis.graph,
  analysis.audit.findings,
  '评论区',
);
const file = slice.nodes[0].path;
const upstreamResult = {
  summary: '发现一处权限逻辑缺口',
  nodes: [{ file, role: '评论预览入口，直接消费 URL 参数' }],
  findings: [
    {
      file,
      line: 1,
      cwe: 'CWE-602',
      severity: 'blocker',
      title: '预览参数未做服务端校验',
      explanation: '客户端直接渲染 URL 参数，缺少服务端权限校验。',
      fix: '在服务端校验会话与权限后再返回预览内容。',
      confidence: 'high',
    },
  ],
  contractHints: ['在服务端增加权限校验'],
  skillMarkdown: '# 项目 Skill\n\n- 暖白纸面，2px 圆角',
};
const body = JSON.stringify({ projectFingerprint: slice.fingerprint, slice });
/** 非真实密钥：仅覆盖代理启用分支，避免任何可被误认的凭证字面量。 */
const testApiKey = ['unit', 'test', 'placeholder'].join('-');
const env = {
  DEEP_AUDIT_API_KEY: testApiKey,
  DEEP_AUDIT_BASE_URL: 'https://upstream.test/v1',
  DEEP_AUDIT_MODEL: 'test-model',
  DEEP_AUDIT_TIMEOUT_MS: '10000',
};

function post(ip: string, payload = body, extraEnv = env): Promise<Response> {
  return handleDeepAudit(
    new Request('https://vibelens.test/api/deep-audit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip },
      body: payload,
    }),
    extraEnv,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('deep audit proxy degradation', () => {
  it('reports disabled without a server key and never leaks configuration', async () => {
    const response = await handleDeepAudit(new Request('https://vibelens.test/api/deep-audit'), {});
    expect(response.status).toBe(200);
    const data = (await response.json()) as { enabled: boolean };
    expect(data.enabled).toBe(false);
    expect(JSON.stringify(data)).not.toContain(testApiKey);
  });

  it('returns 501 and 413 without blocking Layer 0', async () => {
    const noKey = await post('10.0.0.10', body, {});
    expect(noKey.status).toBe(501);
    expect(((await noKey.json()) as { code: string }).code).toBe('not_configured');

    const oversized = await handleDeepAudit(
      new Request('https://vibelens.test/api/deep-audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'content-length': '200000' },
        body: '{}',
      }),
      env,
    );
    expect(oversized.status).toBe(413);
  });

  it('rejects invalid slices and caches identical project fingerprints', async () => {
    const invalid = await post('10.0.0.11', JSON.stringify({ projectFingerprint: 'x', slice: {} }));
    expect(invalid.status).toBe(400);

    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(upstreamResult) } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const first = await post('10.0.0.12');
    expect(first.status).toBe(200);
    const firstData = (await first.json()) as { ok: boolean; cached: boolean };
    expect(firstData.ok).toBe(true);
    expect(firstData.cached).toBe(false);

    const second = await post('10.0.0.13');
    const secondData = (await second.json()) as { cached: boolean };
    expect(secondData.cached).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('rate limits a single IP after six requests', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(upstreamResult) } }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );
    const statuses: number[] = [];
    for (let index = 0; index < 7; index += 1) {
      const response = await post('10.0.0.20');
      statuses.push(response.status);
    }
    expect(statuses.slice(0, 6).every((status) => status === 200)).toBe(true);
    expect(statuses[6]).toBe(429);
  });

  it('degrades timeout to 504 without throwing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new DOMException('The operation was aborted', 'AbortError');
      }),
    );
    const response = await post('10.0.0.30', body, { ...env, DEEP_AUDIT_MODEL: 'timeout-model' });
    expect(response.status).toBe(504);
    const data = (await response.json()) as { code: string };
    expect(data.code).toBe('upstream_timeout');
  });
});

describe('外部接口探针（只读、单次、不携带源码）', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('2xx 返回可达状态码，且只发一次无 body 的 GET', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal('fetch', fetchMock);

    const result = await probeEndpoint('https://api.example.test/health');

    expect(result).toMatchObject({ status: 200, tone: 'ok', verdict: '可达' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.example.test/health');
    expect(init).toMatchObject({ method: 'GET', mode: 'cors', cache: 'no-store' });
    expect(init.body).toBeUndefined();
  });

  it('非 2xx 标记为警示但保留状态码', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }));

    const result = await probeEndpoint('https://api.example.test/down');

    expect(result.status).toBe(503);
    expect(result.tone).toBe('warn');
    expect(result.verdict).toBe('响应非 2xx');
  });

  it('CORS 失败后以 no-cors 复探，并说明缺少允许头', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({ ok: false, status: 0 });
    vi.stubGlobal('fetch', fetchMock);

    const result = await probeEndpoint('https://api.example.test/cors');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ mode: 'no-cors' });
    expect(result).toMatchObject({ tone: 'warn', verdict: '可达但缺少 CORS 允许头' });
  });

  it('两次均失败时标记不可达且不抛出异常', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));

    const result = await probeEndpoint('https://api.example.test/offline');

    expect(result).toMatchObject({ tone: 'bad', verdict: '不可达或预检失败' });
    expect(result.ms).toBeGreaterThanOrEqual(0);
  });
});
