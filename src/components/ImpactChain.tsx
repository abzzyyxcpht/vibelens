import type { ImpactPath } from '../core/graph/impact';
import type { ImpactChain as ImpactChainData } from '../core/graph/impact';
import { basename } from '../core/utils/path';

interface Props {
  chain: ImpactChainData;
  onSelect(path: string): void;
}

function Route({ item, onSelect, selectLast = false }: { item: ImpactPath; onSelect(path: string): void; selectLast?: boolean }) {
  const target = item.path.find((path) => path !== '') ?? '';
  const selected = (selectLast ? item.path.at(-1) : item.path[0]) ?? target;
  return (
    <button className="impact-route" type="button" onClick={() => onSelect(selected)} title={item.path.join(' → ')}>
      <span className={`impact-evidence ${item.evidence}`}>
        {item.evidence === 'ast-direct' ? '直接' : '传递'} · {item.depth} 层
      </span>
      <span className="impact-path">
        {item.path.map((path, index) => (
          <span key={`${path}-${index}`}>
            {index > 0 && <i aria-hidden="true">→</i>}
            <b>{basename(path)}</b>
          </span>
        ))}
      </span>
    </button>
  );
}

export function ImpactChain({ chain, onSelect }: Props) {
  const empty = chain.upstream.length === 0 && chain.downstream.length === 0 && chain.inferred.length === 0;
  return (
    <div className="impact-chain">
      <div className="impact-target">
        <span>当前靶点</span>
        <strong className="mono" title={chain.targetPath}>{chain.targetPath}</strong>
      </div>
      {empty && <p className="empty-line">当前靶点没有已识别的上下游依赖或同源字面量传播。</p>}
      <div className="impact-columns">
        {chain.upstream.length > 0 && (
          <section>
            <h4>谁会受到它的改动影响</h4>
            <p>沿 import 反向追踪；越靠上游，回归风险越接近入口。</p>
            {chain.upstream.map((item) => <Route key={item.path.join('|')} item={item} onSelect={onSelect} />)}
          </section>
        )}
        {chain.downstream.length > 0 && (
          <section>
            <h4>它依赖哪些实现</h4>
            <p>沿 import 正向追踪；这些文件是本次修复的只读上下文。</p>
            {chain.downstream.map((item) => <Route key={item.path.join('|')} item={item} onSelect={onSelect} selectLast />)}
          </section>
        )}
      </div>
      {chain.inferred.length > 0 && (
        <section className="impact-inferred">
          <h4>推断影响 · 需要人工确认</h4>
          <p>以下文件包含相同字面量，但没有因此生成 import 依赖边。</p>
          {chain.inferred.map((item) => (
            <button key={item.path} type="button" onClick={() => onSelect(item.path)} title={item.reason}>
              <span className="mono">{item.path}</span>
              <span>{item.reason}</span>
            </button>
          ))}
        </section>
      )}
    </div>
  );
}
