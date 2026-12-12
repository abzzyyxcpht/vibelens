import { useState } from 'react';
import type { AgentToolStep } from '../../core/agent/workbench';

/** 编码智能体工具调用轨迹卡：真实展示 AST、冲击波、模型调用、护栏防火墙与复扫的每一步耗时与状态。 */
export function AgentTraceCard({
  steps,
  defaultOpen = false,
}: {
  steps: AgentToolStep[];
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  if (steps.length === 0) return null;

  const totalMs = steps.reduce((sum, item) => sum + item.durationMs, 0);
  const hasWarn = steps.some((item) => item.status !== 'ok');

  return (
    <div className="trace-card">
      <button
        type="button"
        className="trace-toggle"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className={`trace-dot ${hasWarn ? 'warn' : 'ok'}`} aria-hidden="true" />
        <span className="trace-title">
          已执行 <b className="mono">{steps.length}</b> 项工程工具调用
        </span>
        <span className="trace-summary mono">
          {steps.map((item) => item.tool).join(' → ')}
        </span>
        <span className="trace-ms mono">{totalMs}ms</span>
        <span className="trace-caret" aria-hidden="true">
          {open ? '▾' : '▸'}
        </span>
      </button>

      {open && (
        <ol className="trace-steps">
          {steps.map((step) => (
            <li key={step.id} className={`trace-step state-${step.status}`}>
              <div className="trace-step-head">
                <span className={`trace-mark mono state-${step.status}`} aria-hidden="true">
                  {step.status === 'ok' ? '✓' : step.status === 'warn' ? '!' : '×'}
                </span>
                <code className="trace-tool mono">{step.tool}</code>
                <span className="trace-args mono">{step.argsSummary}</span>
                <span className="trace-step-ms mono">{step.durationMs}ms</span>
              </div>
              <p className="trace-step-detail">{step.detail}</p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
