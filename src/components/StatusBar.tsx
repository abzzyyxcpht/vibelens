import { useEffect, useRef, useState } from 'react';
import { formatNumber } from '../core/utils/hash';
import { useAppStore } from '../state/store';

/**
 * 底部状态栏：常驻只保留工作状态、文件、依赖、缺陷与就绪分。
 * 环路、供应链、模式等技术元数据收进「详情」浮层，避免状态栏变成调试控制台。
 */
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
  const [detailsOpen, setDetailsOpen] = useState(false);
  const detailsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!detailsOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!detailsRef.current?.contains(event.target as Node)) setDetailsOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [detailsOpen]);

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
      <div
        className="status-cell"
        title={`阻断 ${blockers} 项 / 警示 ${warnings} 项 / 缺失 ${findings.length - blockers - warnings} 项`}
      >
        缺陷 <strong>{formatNumber(findings.length)}</strong>
        {blockers > 0 && <span className="status-block">阻断 {blockers}</span>}
      </div>
      <div className="status-cell" title={healthTitle}>
        就绪分 <strong>{healthSnapshot ? healthSnapshot.readiness : '—'}</strong>
      </div>

      <div className="status-spacer" />

      <div className="status-details" ref={detailsRef}>
        <button
          className={`status-cell status-more${detailsOpen ? ' open' : ''}`}
          type="button"
          aria-expanded={detailsOpen}
          aria-haspopup="true"
          onKeyDown={(event) => { if (event.key === 'Escape' && detailsOpen) { event.stopPropagation(); setDetailsOpen(false); } }}
          onClick={() => setDetailsOpen((current) => !current)}
        >
          详情
          <span className="status-caret" aria-hidden="true">⌃</span>
        </button>
        {detailsOpen && (
          <div className="status-popover" role="dialog" aria-label="状态详情">
            <div>
              <span>环路</span>
              <strong>
                {graph.cycleComponentCount} 组 · {graph.cycleFileCount} 文件
              </strong>
            </div>
            <div title={cycleTitle}>
              <span>环内条目</span>
              <strong>{graph.cycleMembers.length}</strong>
            </div>
            <div title={supplyStats?.errors.join('；') || '供应链核验状态（OSV / deps.dev / npm）'}>
              <span>供应链</span>
              <strong>{supplyLabel}</strong>
            </div>
            <div title="语义深诊完成前保持确定性引擎模式，断网仍可用">
              <span>模式</span>
              <strong>{modeLabel}</strong>
            </div>
            <div title="所有解析与规则执行在浏览器内完成，源码不上传">
              <span>隐私</span>
              <strong>源码留在本机</strong>
            </div>
          </div>
        )}
      </div>
    </footer>
  );
}
