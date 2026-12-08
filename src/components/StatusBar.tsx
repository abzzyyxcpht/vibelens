import { formatNumber } from '../core/utils/hash';
import { useAppStore } from '../state/store';

export function StatusBar() {
  const phase = useAppStore((state) => state.phase);
  const progress = useAppStore((state) => state.progress);
  const files = useAppStore((state) => state.files);
  const graph = useAppStore((state) => state.graph);
  const findings = useAppStore((state) => state.findings);
  const error = useAppStore((state) => state.error);
  const supplyStatus = useAppStore((state) => state.supplyStatus);
  const supplyStats = useAppStore((state) => state.supplyStats);
  const semanticStatus = useAppStore((state) => state.semanticStatus);
  const healthSnapshot = useAppStore((state) => state.healthSnapshot);

  const blockers = findings.filter((finding) => finding.severity === 'blocker').length;
  const warnings = findings.filter((finding) => finding.severity === 'warning').length;
  const busy = phase === 'ingesting' || phase === 'parsing';
  const dotClass = error ? 'err' : busy ? 'busy' : '';
  const supplyLabel =
    supplyStatus === 'loading'
      ? '核验中'
      : supplyStatus === 'offline'
        ? '离线兜底'
        : supplyStatus === 'ready'
          ? `已核验 ${supplyStats?.network ?? 0}`
          : '待核验';
  const modeLabel =
    semanticStatus === 'done' ? '确定性 + 语义深诊' : semanticStatus === 'running' ? '深诊进行中' : '确定性引擎';

  const statusText =
    phase === 'idle'
      ? '待接入'
      : phase === 'ingesting'
        ? '接入中'
        : phase === 'parsing'
          ? `解析中 ${progress ? `${progress.done}/${progress.total}` : ''}`
          : phase === 'error'
            ? '错误'
            : '就绪';

  const cycleTitle = `SCC 组件 ${graph.cycleComponentCount} 组 · 环内唯一文件 ${graph.cycleFileCount} 个 · 环内文件条目 ${graph.cycleMembers.length} 条`;
  const healthTitle = healthSnapshot
    ? [
        `安全 ${healthSnapshot.dimensions.security}`,
        `供应链 ${healthSnapshot.dimensions.supply}`,
        `部署 ${healthSnapshot.dimensions.deploy}`,
        `架构 ${healthSnapshot.dimensions.architecture}`,
        `视觉 ${healthSnapshot.dimensions.visual}`,
      ].join(' / ')
    : '健康快照生成中';

  return (
    <footer className="status-bar">
      <div className="status-cell">
        <span className={`status-dot ${dotClass}`} />
        <strong>{statusText}</strong>
        <span className="status-faint">端侧解析</span>
      </div>
      <div className="status-cell" title={`源码文件 ${formatNumber(files.length)} 个`}>
        文件 <strong>{formatNumber(files.length)}</strong>
      </div>
      <div className="status-cell" title={`依赖边 ${graph.edges.length} 条`}>
        依赖 <strong>{formatNumber(graph.edges.length)}</strong>
      </div>
      <div className="status-cell" title={cycleTitle}>
        环路{' '}
        <strong>
          {graph.cycleComponentCount} 组 · {graph.cycleFileCount} 文件
        </strong>
      </div>
      <div className="status-cell" title={`阻断 ${blockers} 项 / 警示 ${warnings} 项 / 缺失 ${findings.length - blockers - warnings} 项`}>
        缺陷 <strong>{formatNumber(findings.length)}</strong>
        {blockers > 0 && <span className="status-block">阻断 {blockers}</span>}
      </div>
      <div className="status-cell" title={supplyStats?.errors.join('；') || '供应链核验状态（OSV / deps.dev / npm）'}>
        供应链 <strong>{supplyLabel}</strong>
      </div>
      <div className="status-cell" title={healthTitle}>
        就绪分 <strong>{healthSnapshot ? healthSnapshot.readiness : '—'}</strong>
      </div>
      <div className="status-cell status-grow" title="语义深诊完成前保持确定性引擎模式，断网仍可用">
        模式 <strong>{modeLabel}</strong>
      </div>
      <div className="status-cell" title="所有解析与规则执行在浏览器内完成，源码不上传">
        端侧 · 零上传
      </div>
    </footer>
  );
}
