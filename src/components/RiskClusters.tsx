import { useMemo, useState } from 'react';
import { correlateFindings } from '../core/audit/correlate';
import { useAppStore } from '../state/store';

const KIND_LABEL = { file: '同一文件', rule: '规则族', cycle: '依赖环', impact: '影响面重叠' };

export function RiskClusters() {
  const findings = useAppStore((state) => state.findings);
  const graph = useAppStore((state) => state.graph);
  const files = useAppStore((state) => state.files);
  const checked = useAppStore((state) => state.checkedIds);
  const setChecked = useAppStore((state) => state.setChecked);
  const focusFinding = useAppStore((state) => state.focusFinding);
  const clusters = useMemo(() => correlateFindings(findings, graph, files), [findings, graph, files]);
  const byId = useMemo(() => new Map(findings.map((finding) => [finding.id, finding])), [findings]);
  const [limit, setLimit] = useState(4);
  if (clusters.length === 0) return null;
  return (
    <section className="risk-clusters">
      <div className="section-line">
        <h3>关联发现</h3>
        <span className="card-meta">{clusters.length} 组</span>
      </div>
      {clusters.slice(0, limit).map((cluster) => {
        const inQueue = cluster.findingIds.every((id) => checked.includes(id));
        return (
          <details className="inbox-cluster" key={cluster.id}>
            <summary>
              <span>{KIND_LABEL[cluster.kind]}</span> {cluster.title}
            </summary>
            <p>{cluster.reason}</p>
            <ul>
              {cluster.findingIds.map((id) => {
                const finding = byId.get(id);
                return (
                  finding && (
                    <li key={id}>
                      <button type="button" onClick={() => focusFinding(id)}>
                        <strong>{finding.title}</strong>
                        {finding.origin === 'semantic' && (
                          <span className="inbox-ai">AI 建议 · 待核实</span>
                        )}
                        <small>
                          {finding.file}:{finding.line}
                        </small>
                      </button>
                    </li>
                  )
                );
              })}
            </ul>
            <button
              type="button"
              className="btn tiny"
              onClick={() => setChecked(cluster.findingIds, !inQueue)}
            >
              {inQueue ? '从契约移出本组' : '本组纳入修复契约'}
            </button>
          </details>
        );
      })}
      {clusters.length > limit && (
        <button type="button" className="btn tiny" onClick={() => setLimit(limit + 8)}>
          更多关联组
        </button>
      )}
    </section>
  );
}
