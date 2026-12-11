import { useAppStore } from '../state/store';

export function HealthBanner() {
  const phase = useAppStore((state) => state.phase);
  const diff = useAppStore((state) => state.healthDiff);
  const dismissed = useAppStore((state) => state.healthDismissed);
  const dismiss = useAppStore((state) => state.dismissHealthDiff);
  const setOverlay = useAppStore((state) => state.setOverlay);

  if (phase !== 'ready' || !diff || !diff.improved || dismissed) return null;

  return (
    <div className="vl-health-banner" role="status">
      <span className="stamp ok">复检</span>
      <span className="banner-lead">
        就绪分 <strong className="mono">{diff.previous.readiness} → {diff.current.readiness}</strong>
      </span>
      <span className="banner-chip">
        阻断 <strong className="mono">{diff.previous.blockers} → {diff.current.blockers}</strong>
      </span>
      {diff.removedPackages.length > 0 && (
        <span className="banner-chip">
          移除风险包 <strong className="mono">{diff.removedPackages.length}</strong>
        </span>
      )}
      {diff.clearedWarnings > 0 && (
        <span className="banner-chip">
          警示减少 <strong className="mono">{diff.clearedWarnings}</strong>
        </span>
      )}
      <button className="banner-action" type="button" onClick={() => setOverlay('health')}>
        查看对照
      </button>
      <button className="banner-dismiss" type="button" aria-label="关闭复检提示" onClick={dismiss}>
        ×
      </button>
    </div>
  );
}
