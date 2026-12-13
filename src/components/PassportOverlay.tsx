import { useMemo, useState } from 'react';
import { buildHealthPassport } from '../core/health/metrics';
import { describeParseCoverage } from '../core/health/parseCoverage';
import { PASSPORT_SIZE, renderPassportMarkdown, renderPassportSummary, renderPassportSvg } from '../core/health/passport';
import { renderSarifJson } from '../core/health/sarif';
import { downloadText } from '../core/ingest/download';
import { copyWithFeedback } from '../lib/clipboard';
import { downloadMarkdown, downloadPngFromSvg, safeFileName, svgDataUrl } from '../lib/export';
import { useAppStore } from '../state/store';
import { notify } from '../state/toast';
import { OverlayShell } from './OverlayShell';

export function PassportOverlay() {
  const snapshot = useAppStore((state) => state.healthSnapshot);
  const findings = useAppStore((state) => state.findings);
  const setOverlay = useAppStore((state) => state.setOverlay);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const passport = useMemo(() => (snapshot ? buildHealthPassport(snapshot) : null), [snapshot]);
  const svg = useMemo(() => (passport ? renderPassportSvg(passport) : ''), [passport]);
  const close = () => setOverlay('none');

  const exportPng = async () => {
    if (!passport) return;
    setBusy(true);
    setError(null);
    try {
      await downloadPngFromSvg(`${safeFileName(passport.label)}-passport@2x.png`, svg, 2);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '高清导出失败');
    } finally {
      setBusy(false);
    }
  };

  const exportMarkdown = () => {
    if (!passport) return;
    setError(null);
    downloadMarkdown(`${safeFileName(passport.label)}-passport.md`, renderPassportMarkdown(passport));
  };

  const exportSarif = () => {
    if (!passport) return;
    setError(null);
    downloadText(`${safeFileName(passport.label)}.sarif.json`, renderSarifJson({ label: passport.label, findings }));
    notify('已导出 SARIF 2.1.0 安全审计报告（兼容 GitHub Code Scanning）', {
      tone: 'ok',
      key: 'passport-sarif',
    });
  };

  const copyReadmeSummary = () => {
    if (!passport || !snapshot) return;
    const summary = renderPassportSummary(passport, snapshot.preset, snapshot.supplyDegraded);
    void copyWithFeedback(summary, '已复制 README 审计摘要，可直接粘贴至项目文档');
  };

  return (
    <OverlayShell
      title="上线健康护照"
      caption="端侧确定性审计生成 · 可直接贴进 README 或展示文档"
      wide
      onClose={close}
    >
      {!passport ? (
        <p className="vl-empty">接入项目并完成扫描后生成护照。</p>
      ) : (
        <div className="vl-passport">
          <div className="vl-passport-actions">
            <div className="vl-passport-facts">
              <span>
                就绪分 <strong className="mono">{passport.readiness}</strong>
              </span>
              <span>{passport.verdictLabel}</span>
              <span>
                阻断 <strong className="mono">{passport.blockers}</strong>
              </span>
              <span>
                风险包 <strong className="mono">{passport.packageRisks}</strong>
              </span>
            </div>
            <div className="vl-passport-buttons">
              <button className="btn" type="button" onClick={copyReadmeSummary}>
                复制 README 摘要
              </button>
              <button className="btn" type="button" onClick={exportMarkdown}>
                导出 Markdown
              </button>
              <button className="btn" type="button" onClick={exportSarif}>
                导出 SARIF 2.1
              </button>
              <button className="btn primary" type="button" disabled={busy} onClick={() => void exportPng()}>
                {busy ? '导出中' : '导出 PNG 2x'}
              </button>
            </div>
          </div>
          {error && <p className="vl-error">{error}</p>}
          {(!passport.parseCoverage || passport.verdict === 'incomplete') && <p>{describeParseCoverage(passport.parseCoverage, passport.files)}</p>}
          <div className="vl-passport-frame">
            <img
              src={svgDataUrl(svg)}
              width={PASSPORT_SIZE.width}
              height={PASSPORT_SIZE.height}
              alt={`${passport.label} 上线健康护照`}
            />
          </div>
        </div>
      )}
    </OverlayShell>
  );
}
