import { useMemo, useRef, useState } from 'react';
import type { ChangeEvent, InputHTMLAttributes } from 'react';
import { readContractScope } from '../core/compiler/quality';
import { aggregateBlastRadius } from '../core/graph/blastRadius';
import { useAppStore } from '../state/store';

const directoryProps = {
  webkitdirectory: '',
  directory: '',
} as unknown as InputHTMLAttributes<HTMLInputElement>;

export function RepairScopePanel() {
  const findings = useAppStore((state) => state.findings);
  const checked = useAppStore((state) => state.checkedIds);
  const graph = useAppStore((state) => state.graph);
  const files = useAppStore((state) => state.files);
  const session = useAppStore((state) => state.repairSession);
  const source = useAppStore((state) => state.source);
  const desktop = useAppStore((state) => state.desktop);
  const stale = useAppStore((state) => state.contractStale);
  const setView = useAppStore((state) => state.setView);
  const [busy, setBusy] = useState(false);
  const folderRef = useRef<HTMLInputElement>(null);
  const zipRef = useRef<HTMLInputElement>(null);
  const scope = useMemo(() => {
    if (session && !stale) {
      if (session.scope) return session.scope;
      const { targets } = readContractScope(session.contract);
      return {
        targets: targets.map((path) => ({ path, reason: '已编译的 Guard 白名单' })),
        frozen: session.frozen.map((item) => ({ path: item.path, reason: '已记录基线哈希' })),
      };
    }
    const ids = new Set(checked);
    return aggregateBlastRadius(
      findings.filter((item) => ids.has(item.id)),
      graph,
      files,
    );
  }, [session, stale, findings, checked, graph, files]);
  const verification = session?.verification;
  const returnToSession = () => {
    if (session && useAppStore.getState().source?.projectId === session.projectId) setView('repair');
  };
  const recheck = async () => {
    if (busy || !session || stale) return;
    const store = useAppStore.getState();
    if (source?.kind === 'snippet') {
      store.setOverlay('paste-recheck');
      return;
    }
    if (!desktop && source?.kind === 'zip') {
      zipRef.current?.click();
      return;
    }
    if (!desktop && source?.kind === 'folder') {
      folderRef.current?.click();
      return;
    }
    setBusy(true);
    try {
      if (desktop) await store.refreshDesktopProject();
      else if (source?.kind === 'sample' && source.sampleId) await store.loadSample(source.sampleId);
      else if (source?.kind === 'github' && source.repo) {
        const prefix = 'github:' + source.repo + '@';
        const ref = source.projectId?.startsWith(prefix)
          ? source.projectId.slice(prefix.length)
          : undefined;
        await store.ingestGithubRepo(
          ref ? 'https://github.com/' + source.repo + '/tree/' + encodeURIComponent(ref) : source.repo,
        );
      }
      returnToSession();
    } finally {
      setBusy(false);
    }
  };
  const onFolder = async (event: ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (selected.length) {
      await useAppStore.getState().ingestFolder(selected);
      returnToSession();
    }
  };
  const onZip = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) {
      await useAppStore.getState().ingestZip(file);
      returnToSession();
    }
  };
  return (
    <section className="boundary-review">
      <h2>修改边界</h2>
      <p className="scope-caption">白名单外的文件均为只读。冻结清单列出需要重点保护的依赖与配置。</p>
      {[
        { title: '允许修改', list: scope.targets },
        { title: '绝对冻结', list: scope.frozen },
      ].map(({ title, list }) => (
        <details className="scope-fold" key={title}>
          <summary>
            {title}
            <b className="mono">{list.length}</b>
          </summary>
          <ul>
            {list.map((item) => (
              <li key={item.path}>
                <code>{item.path}</code>
                <span>{item.reason}</span>
              </li>
            ))}
          </ul>
          {!list.length && <p>当前范围内没有此类文件。</p>}
        </details>
      ))}
      {session && (
        <section className="recheck-result" data-status={verification?.status ?? 'waiting'}>
          <h2>修复后复检</h2>
          <p className="recheck-status">
            {stale
              ? '请先重新编译当前选择'
              : !verification
                ? '等待修复后的项目'
                : verification.status === 'pass'
                  ? '静态复检通过'
                  : verification.status === 'fail'
                    ? '复检尚未通过'
                    : '仍需补充证据'}
          </p>
          {!stale && verification && (
            <ul>
              {verification.reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
              {verification.frozenChanges.map((change) => (
                <li key={change.path}>
                  <code>{change.path}</code> · {change.reason}
                </li>
              ))}
            </ul>
          )}
          <div className="delivery-actions">
            <button className="btn" disabled={busy || stale} onClick={() => void recheck()}>
              {busy
                ? '正在复扫…'
                : source?.kind === 'snippet'
                  ? '粘贴修复后代码'
                : desktop
                  ? '重新扫描项目'
                  : source?.kind === 'sample'
                    ? '重新扫描样本'
                    : source?.kind === 'github'
                      ? '重新读取公开仓库'
                      : source?.kind === 'zip'
                        ? '选择修复后 ZIP'
                        : '选择修复后文件夹'}
            </button>
            {verification && (
              <button className="text-btn" onClick={() => setView('timeline')}>
                审查变化 →
              </button>
            )}
          </div>
          <button
            className="text-btn discard-contract"
            onClick={() => {
              if (window.confirm('放弃当前契约和复检基线？历史快照会保留。'))
                useAppStore.getState().discardRepairSession();
            }}
          >
            放弃当前契约
          </button>
        </section>
      )}
      <input ref={folderRef} type="file" multiple hidden {...directoryProps} onChange={onFolder} />
      <input ref={zipRef} type="file" accept=".zip,application/zip" hidden onChange={onZip} />
    </section>
  );
}
