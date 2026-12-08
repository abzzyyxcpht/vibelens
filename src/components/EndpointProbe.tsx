import { useState } from 'react';
import type { NetworkEndpoint } from '../core/types';

interface ProbeResult {
  phase: 'running' | 'done';
  status?: number;
  ms?: number;
  tone?: 'ok' | 'warn' | 'bad';
  verdict?: string;
}

const PROBE_TIMEOUT_MS = 8000;

async function probe(url: string): Promise<ProbeResult> {
  const started = performance.now();
  try {
    const response = await fetch(url, {
      method: 'GET',
      mode: 'cors',
      cache: 'no-store',
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    return {
      phase: 'done',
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
        signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      });
      return {
        phase: 'done',
        ms: Math.round(performance.now() - started),
        tone: 'warn',
        verdict: '可达但缺少 CORS 允许头',
      };
    } catch {
      return {
        phase: 'done',
        ms: Math.round(performance.now() - started),
        tone: 'bad',
        verdict: '不可达或预检失败',
      };
    }
  }
}

/** 外部接口现场探针：只在用户点击时请求一次，不自动批量探测。 */
export function EndpointProbe({ endpoints }: { endpoints: NetworkEndpoint[] }) {
  const [results, setResults] = useState<Record<string, ProbeResult>>({});

  if (endpoints.length === 0) return null;

  const run = async (endpoint: NetworkEndpoint) => {
    const key = `${endpoint.method}:${endpoint.url}`;
    if (results[key]?.phase === 'running') return;
    setResults((current) => ({ ...current, [key]: { phase: 'running' } }));
    const result = await probe(endpoint.url);
    setResults((current) => ({ ...current, [key]: result }));
  };

  return (
    <div className="endpoint-probe">
      <div className="section-head">
        <h3>外部接口 · 现场探测</h3>
        <span>{endpoints.length}</span>
      </div>
      <p className="probe-note">只在点击时发起一次跨域 GET，用于区分「本地能跑、上线跨域报错」。</p>
      {endpoints.map((endpoint) => {
        const key = `${endpoint.method}:${endpoint.url}`;
        const result = results[key];
        return (
          <div className="probe-row" key={key}>
            <div className="probe-meta">
              <span className="probe-method">{endpoint.method}</span>
              <span className="probe-url" title={endpoint.url}>
                {endpoint.url}
              </span>
              <span className="probe-line">L{endpoint.line}</span>
            </div>
            <div className="probe-action">
              <button
                className="btn tiny quiet"
                type="button"
                disabled={result?.phase === 'running'}
                onClick={() => void run(endpoint)}
              >
                {result?.phase === 'running' ? '探测中' : '现场探测'}
              </button>
              {result?.phase === 'done' && (
                <span className={`probe-result ${result.tone ?? 'bad'}`}>
                  {result.status ? `HTTP ${result.status} · ` : ''}
                  {result.ms}ms · {result.verdict}
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
