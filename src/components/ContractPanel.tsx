import { useMemo, useState } from 'react';
import { buildFixPreview } from '../core/compiler/fixPreview';
import { inspectContract } from '../core/compiler/quality';
import { buildTraePrompt, compilerFileName, type TraePromptMode } from '../core/compiler/traeSolo';
import { buildContractZip, buildSourceZip, downloadBlob, downloadText } from '../core/ingest/download';
import { safeFileName } from '../lib/export';
import { useAppStore } from '../state/store';
import { notify } from '../state/toast';
import { Icon } from './icons';
import { TraeWriteDialog } from './TraeWriteDialog';
import '../styles/delivery.css';

function DocumentMark() {
  return (
    <div className="document-mark" aria-hidden="true">
      <i />
      <i />
      <i />
    </div>
  );
}

export function ContractPanel() {
  const contract = useAppStore((state) => state.contract);
  const session = useAppStore((state) => state.repairSession);
  const sandboxPatch = useAppStore((state) => state.sandboxPatch);
  const healthSnapshot = useAppStore((state) => state.healthSnapshot);
  const stale = useAppStore((state) => state.contractStale);
  const checked = useAppStore((state) => state.checkedIds);
  const findings = useAppStore((state) => state.findings);
  const files = useAppStore((state) => state.files);
  const blast = useAppStore((state) => state.blast);
  const source = useAppStore((state) => state.source);
  const compile = useAppStore((state) => state.compileContract);
  const applySandboxPatch = useAppStore((state) => state.applySandboxPatch);
  const revertSandboxPatch = useAppStore((state) => state.revertSandboxPatch);
  const setChecked = useAppStore((state) => state.setChecked);
  const setView = useAppStore((state) => state.setView);
  const openSource = useAppStore((state) => state.openSource);
  const desktop = useAppStore((state) => state.desktop);

  const [chosenPath, setChosenPath] = useState('');
  const [writeOpen, setWriteOpen] = useState(false);
  const [promptMode, setPromptMode] = useState<TraePromptMode>('workspace');
  const [patching, setPatching] = useState(false);

  const selected = useMemo(() => {
    const ids = new Set(checked);
    return findings.filter((item) => ids.has(item.id));
  }, [checked, findings]);

  const quality = useMemo(
    () =>
      contract &&
      session &&
      inspectContract({
        contract,
        selected: session.baselineFindings,
        findings,
        files,
        stale,
        expectedTargets: session.scope?.targets.map((item) => item.path),
        expectedFrozen: session.frozen.map((item) => item.path),
      }),
    [contract, session, findings, files, stale],
  );
  const ready = Boolean(quality?.ready);
  const artifact = contract?.artifacts.find((item) => item.path === chosenPath) ?? contract?.artifacts[0];

  const allPatchablePreviews = useMemo(() => {
    const sourceFindings = session && !stale ? session.baselineFindings : selected;
    const allowed = session?.scope ? new Set(session.scope.targets.map((item) => item.path)) : null;
    return sourceFindings
      .map((item) => buildFixPreview(item, files))
      .filter((item): item is NonNullable<typeof item> => item !== null && (!allowed || allowed.has(item.file)));
  }, [session, stale, selected, files]);

  const previews = useMemo(() => allPatchablePreviews.slice(0, 6), [allPatchablePreviews]);

  const currentTargets = !contract && blast ? findings.filter((item) => item.file === blast.targetPath) : [];

  const download = (zip: boolean) => {
    if (!ready || !contract || !artifact) return;
    try {
      if (zip) downloadBlob(compilerFileName(contract.contractId), buildContractZip(contract.artifacts));
      else downloadText(artifact.path.split('/').at(-1)!, artifact.content);
      notify(zip ? '已生成契约 ZIP 并请求下载' : '已生成 Markdown 并请求下载', {
        key: 'contract-download',
        tone: 'ok',
      });
    } catch {
      notify('生成下载文件失败，可重试或复制当前文档。', { key: 'contract-download', tone: 'danger' });
    }
  };

  const downloadPatchedSources = () => {
    try {
      const name = `${safeFileName(source?.label ?? 'vibelens')}-patched.zip`;
      downloadBlob(name, buildSourceZip(files));
      notify('已打包修补后的源码 ZIP 并请求下载', { key: 'sandbox-zip', tone: 'ok' });
    } catch {
      notify('打包修补后源码失败，请重试。', { key: 'sandbox-zip', tone: 'danger' });
    }
  };

  const copy = async () => {
    if (!ready || !artifact) return;
    try {
      await navigator.clipboard.writeText(artifact.content);
      notify('已复制当前文档', { tone: 'ok' });
    } catch {
      notify('浏览器未允许复制，可下载当前文档。', { tone: 'warn' });
    }
  };

  const copyTraePrompt = async () => {
    if (!ready || !contract || !session) return;
    const scope = {
      targets: session.scope?.targets ?? [],
      frozen: session.scope?.frozen ?? session.frozen.map((item) => ({ path: item.path })),
    };
    const prompt = buildTraePrompt(contract, scope, session.baselineFindings, promptMode);
    try {
      await navigator.clipboard.writeText(prompt);
      notify(
        promptMode === 'workspace'
          ? '已复制 TRAE 工作区执行指令（引用 .trae/ 规范）'
          : '已复制 TRAE 独立执行指令（可直接粘贴至对话）',
        { key: 'trae-prompt', tone: 'ok' },
      );
    } catch {
      notify('浏览器未允许复制，请手动复制下方契约文档。', { key: 'trae-prompt', tone: 'warn' });
    }
  };

  const runSandboxPatch = async () => {
    if (patching || !ready || !contract) return;
    setPatching(true);
    try {
      await applySandboxPatch();
    } finally {
      setPatching(false);
    }
  };

  const runRevertPatch = async () => {
    if (patching || !sandboxPatch) return;
    setPatching(true);
    try {
      await revertSandboxPatch();
    } finally {
      setPatching(false);
    }
  };

  const scopeActions = currentTargets.length > 0 && (
    <button
      className="btn"
      onClick={() =>
        setChecked(
          currentTargets.map((item) => item.id),
          true,
        )
      }
    >
      加入当前靶点的 {currentTargets.length} 条风险
    </button>
  );

  if (!contract && !selected.length) {
    return (
      <section className="contract-desk idle">
        <DocumentMark />
        <div>
          <h2>创建修复契约</h2>
          <p>选择本次要解决的风险，将允许修改的文件、冻结边界与验收条件交给 TRAE。</p>
        </div>
        <div className="artifact-pair">
          <div>
            <b>Fix Spec</b>
            <span>修复目标与验收</span>
          </div>
          <div>
            <b>Guard</b>
            <span>修改边界与约束</span>
          </div>
        </div>
        <div className="delivery-actions">
          <button className="btn primary" onClick={() => setView('risks')}>
            选择风险 <span aria-hidden="true">→</span>
          </button>
          {scopeActions}
        </div>
      </section>
    );
  }

  return (
    <section className="contract-desk">
      <div className="desk-document">
        <DocumentMark />
        <div>
          <h2>{contract ? '修复契约' : '契约草稿'}</h2>
          <p>
            {contract ? contract.contractId : 'TRAE SOLO'}
            <span> · </span>
            {contract
              ? `${contract.summary.targets} 个靶点 · ${contract.summary.frozen} 个冻结文件 · 冲击指数 ${contract.summary.score}`
              : `${selected.length} 条风险，涉及 ${new Set(selected.map((item) => item.file)).size} 个文件`}
          </p>
        </div>
      </div>

      {quality && (
        <details
          className={'quality-review' + (ready ? '' : ' stopped')}
          key={ready ? 'review' : 'stopped'}
          open={!ready}
        >
          <summary>
            <strong>{ready ? '契约检查通过' : '契约需要更新'}</strong>
            <span>
              {quality.checks.filter((item) => item.status === 'pass').length} / {quality.checks.length} 项通过
            </span>
          </summary>
          <ul>
            {quality.checks.map((item) => (
              <li key={item.id} data-state={item.status}>
                <span className="quality-indicator">
                  {item.status === 'stop' ? '需处理' : item.status === 'notice' ? '提醒' : '通过'}
                </span>
                <div>
                  <b>{item.label}</b>
                  <p>{item.detail}</p>
                </div>
              </li>
            ))}
          </ul>
        </details>
      )}
      {quality?.checks.find((item) => item.id === 'other')?.status === 'notice' && (
        <p className="delivery-advisory">{quality.checks.find((item) => item.id === 'other')!.detail}</p>
      )}

      <div className="delivery-actions">
        {contract && (
          <button className="btn primary" disabled={!ready} onClick={() => download(true)}>
            <Icon name="download" size={16} />
            下载 ZIP
          </button>
        )}
        {contract && session && (
          <div className="trae-prompt-group" role="group" aria-label="TRAE 执行指令">
            <button className="btn" type="button" disabled={!ready} onClick={() => void copyTraePrompt()}>
              复制 TRAE 指令
            </button>
            <select
              className="category-select"
              aria-label="TRAE 指令模式"
              value={promptMode}
              onChange={(event) => setPromptMode(event.target.value as TraePromptMode)}
            >
              <option value="workspace">配合 .trae/ 规范</option>
              <option value="standalone">自包含直接粘贴</option>
            </select>
          </div>
        )}
        <button
          className={'btn' + (!contract || stale ? ' primary' : '')}
          disabled={!selected.length}
          onClick={compile}
        >
          {contract ? '重新编译' : '编译 TRAE SOLO 契约'}
        </button>
        {contract && ready && allPatchablePreviews.length > 0 && (
          <button
            className="btn"
            type="button"
            disabled={patching}
            onClick={() => void runSandboxPatch()}
            title="仅在浏览器内存中按手术靶点应用确定性补丁，并走完整 AST + 规则 + 冻结哈希复检闭环"
          >
            <Icon name="flask" size={15} />
            {patching ? '正在复检…' : `沙盒试修并复检（${allPatchablePreviews.length} 处）`}
          </button>
        )}
        {desktop && window.vibelens?.isDesktop && contract && (
          <button className="btn" disabled={!ready} onClick={() => setWriteOpen(true)}>
            写入 .trae/
          </button>
        )}
        {scopeActions}
      </div>

      {sandboxPatch && (
        <section className="sandbox-report" aria-label="沙盒试修结果">
          <div className="sandbox-report-head">
            <div>
              <strong>沙盒试修已实时复检</strong>
              <p>
                已在内存中修补 {sandboxPatch.applied.length} 处（{sandboxPatch.touchedPaths.length} 个手术靶点）
                {session?.baseline && healthSnapshot
                  ? ` · 阻断 ${session.baseline.blockers} → ${healthSnapshot.blockers} · 就绪分 ${session.baseline.readiness} → ${healthSnapshot.readiness}`
                  : ''}
                {session?.verification
                  ? ` · 冻结文件改动 ${session.verification.frozenChanges.length} 处`
                  : ''}
              </p>
            </div>
            <div className="delivery-actions">
              <button className="btn" type="button" onClick={downloadPatchedSources}>
                <Icon name="download" size={15} />
                下载修补后源码 ZIP
              </button>
              <button className="btn quiet" type="button" disabled={patching} onClick={() => void runRevertPatch()}>
                还原原始源码
              </button>
            </div>
          </div>
          <ul className="sandbox-patch-list">
            {sandboxPatch.applied.map((item) => (
              <li key={`${item.findingId}:${item.line}`}>
                <span className="mono">{item.ruleId}</span>
                <button
                  type="button"
                  className="repair-source-link"
                  onClick={() => openSource(item.file, item.line)}
                >
                  {item.file}:{item.line}
                </button>
                <span>{item.title}</span>
              </li>
            ))}
          </ul>
          <p className="sandbox-note">
            沙盒试修只修改浏览器内存副本并执行完整 AST 复扫，不会改动磁盘原文件；其余需结构重构的风险请交给 TRAE 按上方契约完成。
          </p>
        </section>
      )}

      {contract && artifact && (
        <div className="artifact-reader">
          <div className="artifact-reader-bar">
            <div className="artifact-switch" role="group" aria-label="契约文档">
              {contract.artifacts.map((item) => (
                <button
                  key={item.path}
                  type="button"
                  aria-pressed={artifact.path === item.path}
                  onClick={() => setChosenPath(item.path)}
                >
                  {item.path === contract.specPath ? 'Fix Spec' : item.path === contract.rulesPath ? 'Guard' : 'Skill'}
                </button>
              ))}
            </div>
            <div className="delivery-actions">
              <button className="text-btn" disabled={!ready} onClick={() => void copy()}>
                复制
              </button>
              <button className="text-btn" disabled={!ready} onClick={() => download(false)}>
                下载 MD
              </button>
            </div>
          </div>
          <p className="artifact-path mono">{artifact.path}</p>
          <pre className="artifact-content" tabIndex={0} aria-label="契约原文">
            {artifact.content}
          </pre>
          <details className="desk-meta">
            <summary>编译记录</summary>
            <p>
              {contract.label} · {contract.targetId} · {new Date(contract.generatedAt).toLocaleString('zh-CN')}
            </p>
          </details>
        </div>
      )}

      {previews.length > 0 && (
        <details className="desk-preview" open={!contract}>
          <summary>
            最小修改 Diff <span>{allPatchablePreviews.length} 份确定性补丁预览</span>
          </summary>
          {previews.map((preview) => (
            <div className="diff-block" key={preview.findingId}>
              <div className="diff-head">
                <b>{preview.title}</b>
                <span className="path">{preview.file}</span>
              </div>
              <p className="diff-why">{preview.rationale}</p>
              <pre className="diff-pre" tabIndex={0}>
                {preview.diff}
              </pre>
            </div>
          ))}
        </details>
      )}
      {writeOpen && ready && contract && (
        <TraeWriteDialog artifacts={contract.artifacts} onClose={() => setWriteOpen(false)} />
      )}
    </section>
  );
}
