export interface EndpointProbeResult {
  status?: number;
  ms: number;
  tone: 'ok' | 'warn' | 'bad';
  verdict: string;
}

const DEFAULT_PROBE_TIMEOUT_MS = 8000;

/**
 * 外部接口现场探针：仅由用户点击触发一次跨域 GET，只请求目标 URL，不携带源码、查询参数或凭证。
 * 先走 cors 读取状态码；失败时用 no-cors 再探一次，用于区分「网络不可达」与「可达但缺少 CORS 头」。
 */
export async function probeEndpoint(
  url: string,
  timeoutMs: number = DEFAULT_PROBE_TIMEOUT_MS,
): Promise<EndpointProbeResult> {
  const started = performance.now();
  try {
    const response = await fetch(url, {
      method: 'GET',
      mode: 'cors',
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
    return {
      status: response.status,
      ms: Math.round(performance.now() - started),
      tone: response.ok ? 'ok' : 'warn',
      verdict: response.ok ? '可达' : '响应非 2xx',
    };
  } catch {
    // CORS 失败与网络不可达在 fetch 中都表现为 TypeError；用 no-cors 再探一次区分两者。
    try {
      await fetch(url, {
        method: 'GET',
        mode: 'no-cors',
        cache: 'no-store',
        signal: AbortSignal.timeout(timeoutMs),
      });
      return {
        ms: Math.round(performance.now() - started),
        tone: 'warn',
        verdict: '可达但缺少 CORS 允许头',
      };
    } catch {
      return {
        ms: Math.round(performance.now() - started),
        tone: 'bad',
        verdict: '不可达或预检失败',
      };
    }
  }
}
