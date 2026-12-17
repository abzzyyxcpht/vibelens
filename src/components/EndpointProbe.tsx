import { useState } from 'react';
import { probeEndpoint, type EndpointProbeResult } from '../core/providers/endpointProbe';
import type { NetworkEndpoint } from '../core/types';

interface ProbeState extends EndpointProbeResult {
  phase: 'running' | 'done';
}

/** 外部接口现场探针：只在用户点击时请求一次，不自动批量探测。 */
export function EndpointProbe({ endpoints }: { endpoints: NetworkEndpoint[] }) {
  const [results, setResults] = useState<Record<string, ProbeState>>({});

  if (endpoints.length === 0) return null;

  const run = async (endpoint: NetworkEndpoint) => {
    const key = `${endpoint.method}:${endpoint.url}`;
    if (results[key]?.phase === 'running') return;
    setResults((current) => ({
      ...current,
      [key]: { phase: 'running', ms: 0, tone: 'warn', verdict: '' },
    }));
    const result = await probeEndpoint(endpoint.url);
    setResults((current) => ({ ...current, [key]: { ...result, phase: 'done' } }));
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
                <span className={`probe-result ${result.tone}`}>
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
