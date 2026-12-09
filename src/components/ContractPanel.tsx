import { useEffect, useMemo, useState } from 'react';
import { buildFixPreview } from '../core/compiler/fixPreview';
import { compilerFileName } from '../core/compiler/traeSolo';
import { buildContractZip, downloadBlob, downloadText } from '../core/ingest/download';
import { useAppStore } from '../state/store';
import { TraeWriteDialog } from './TraeWriteDialog';

type ArtifactTab = 'spec' | 'rules' | 'skill';

export function ContractPanel() {
  const contract = useAppStore((state) => state.contract);
  const contractStale = useAppStore((state) => state.contractStale);
  const checkedIds = useAppStore((state) => state.checkedIds);
  const findings = useAppStore((state) => state.findings);
  const files = useAppStore((state) => state.files);
  const blast = useAppStore((state) => state.blast);
  const compileContract = useAppStore((state) => state.compileContract);
  const setChecked = useAppStore((state) => state.setChecked);
  const desktop = useAppStore((state) => state.desktop);
  const desktopAvailable = typeof window !== 'undefined' && Boolean(window.vibelens?.isDesktop);
  const [artifactTab, setArtifactTab] = useState<ArtifactTab>('spec');
  const [copied, setCopied] = useState(false);
  const [writeOpen, setWriteOpen] = useState(false);

  useEffect(() => {
    setArtifactTab('spec');
    setCopied(false);
  }, [contract?.contractId]);

  const checkedFindings = findings.filter((finding) => checkedIds.includes(finding.id));
  const previews = useMemo(
    () =>
      findings
        .filter((finding) => checkedIds.includes(finding.id))
        .slice(0, 8)
        .map((finding) => buildFixPreview(finding, files))
        .filter((preview): preview is NonNullable<typeof preview> => preview !== null)
        .slice(0, 4),
    [checkedIds, findings, files],
  );
  const involvedFiles = new Set(checkedFindings.map((finding) => finding.file)).size;
  const skillArtifact = contract?.artifacts.find((artifact) => artifact.path.includes('/skills/'));
  const artifactPath = contract
    ? artifactTab === 'spec'
      ? contract.specPath
      : artifactTab === 'rules'
        ? contract.rulesPath
        : skillArtifact?.path
    : undefined;
  const content = contract && artifactPath
    ? contract.artifacts.find((artifact) => artifact.path === artifactPath)?.content ?? ''
    : '';

  const downloadZip = () => {
    if (!contract) return;
    downloadBlob(compilerFileName(contract.contractId), buildContractZip(contract.artifacts));
  };

  const downloadCurrent = () => {
    if (!contract) return;
    const filename =
      artifactTab === 'spec' ? 'vibe-fix-spec.md' : artifactTab === 'rules' ? 'vibe-guard.md' : 'vibe-project-skill.md';
    downloadText(filename, content);
  };

  const copyCurrent = async () => {
    if (!content) return;
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      setCopied(false);
    }
  };

  const currentTargetFindings = blast
    ? findings.filter((finding) => finding.file === blast.targetPath)
    : [];

  return (
    <div className="panel-scroll">
      <div className="contract-scroll">
        <div className="contract-summary">
          <div className="cell">
            <div className="label">勾选缺陷</div>
            <div className="value">{contract ? contract.summary.findings : checkedIds.length}</div>
          </div>
          <div className="cell">
            <div className="label">手术靶点</div>
            <div className="value">{contract ? contract.summary.targets : '—'}</div>
          </div>
          <div className="cell">
            <div className="label">冻结文件</div>
            <div className="value">{contract ? contract.summary.frozen : '—'}</div>
          </div>
          <div className="cell">
            <div className="label">冲击指数</div>
            <div className="value">{contract ? contract.summary.score : '—'}</div>
          </div>
        </div>

        <div className="contract-actions">
          <button
            className="btn primary"
            type="button"
            disabled={checkedIds.length === 0}
            onClick={compileContract}
          >
            {contract ? '重新编译' : '编译 TRAE SOLO 契约'}
          </button>
          {contract && (
            <>
              <button className="btn" type="button" onClick={downloadZip}>
                下载 ZIP
              </button>
              <button className="btn" type="button" onClick={downloadCurrent}>
                下载当前 MD
              </button>
              <button className="btn" type="button" onClick={() => void copyCurrent()}>
                {copied ? '已复制' : '复制'}
              </button>
              {desktopAvailable && desktop && (
                <button className="btn" type="button" onClick={() => setWriteOpen(true)}>
                  写入 .trae/
                </button>
              )}
            </>
          )}
        </div>

        {checkedIds.length === 0 && !contract && (
          <div className="blank-note" style={{ marginTop: 10 }}>
            先在缺陷列表勾选要修复的条目。契约会自动合并每条缺陷的冲击波，计算手术靶点与冻结白名单，再逆向编译为
            TRAE SOLO 可执行规范。
          </div>
        )}

        {checkedIds.length > 0 && (
          <div className="contract-meta">
            <div>
              已勾选 {checkedIds.length} 条缺陷 · 涉及 {involvedFiles} 个文件
            </div>
            <div>编译为纯函数 · 不调用模型 · Layer 0 零费用</div>
          </div>
        )}

        {previews.length > 0 && (
          <div className="fix-preview">
            <div className="section-head">
              <h3>最小修改 Diff</h3>
              <span>{previews.length} / {checkedIds.length}</span>
            </div>
            {previews.map((preview) => (
              <div className="diff-block" key={preview.findingId}>
                <div className="diff-head">
                  <span>{preview.title}</span>
                  <span className="path" title={preview.file}>
                    {preview.file}
                  </span>
                </div>
                <p className="diff-why">{preview.rationale}</p>
                <pre className="diff-pre">{preview.diff}</pre>
              </div>
            ))}
          </div>
        )}

        {contract && (
          <>
            <div className="contract-meta">
              <div>
                CONTRACT <span className="path">{contract.contractId}</span>
                {contractStale && <span className="stale-badge">勾选已变更 · 需重编译</span>}
              </div>
              <div>
                COMPILER {contract.label} / {contract.targetId}
              </div>
              <div>GENERATED {contract.generatedAt.replace('T', ' ').slice(0, 19)}</div>
              <div>
                SPEC <span className="path">{contract.specPath}</span>
              </div>
              <div>
                RULES <span className="path">{contract.rulesPath}</span>
              </div>
              {skillArtifact && (
                <div>
                  SKILL <span className="path">{skillArtifact.path}</span>
                </div>
              )}
            </div>

            <div className="artifact-tabs">
              <button
                className={`artifact-tab ${artifactTab === 'spec' ? 'active' : ''}`}
                type="button"
                onClick={() => setArtifactTab('spec')}
              >
                vibe-fix-spec.md
              </button>
              <button
                className={`artifact-tab ${artifactTab === 'rules' ? 'active' : ''}`}
                type="button"
                onClick={() => setArtifactTab('rules')}
              >
                vibe-guard.md
              </button>
              {skillArtifact && (
                <button
                  className={`artifact-tab ${artifactTab === 'skill' ? 'active' : ''}`}
                  type="button"
                  onClick={() => setArtifactTab('skill')}
                >
                  SKILL.md
                </button>
              )}
            </div>
            <pre className="code-preview">{content}</pre>
          </>
        )}

        {!contract && currentTargetFindings.length > 0 && (
          <div className="blast-actions">
            <button
              className="btn tiny"
              type="button"
              onClick={() => setChecked(currentTargetFindings.map((finding) => finding.id), true)}
            >
              勾选当前靶点 {currentTargetFindings.length} 条缺陷
            </button>
          </div>
        )}
      </div>
      {writeOpen && contract && (
        <TraeWriteDialog artifacts={contract.artifacts} onClose={() => setWriteOpen(false)} />
      )}
    </div>
  );
}
