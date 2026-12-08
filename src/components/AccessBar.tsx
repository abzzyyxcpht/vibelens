import { useRef, useState } from 'react';
import type { ChangeEvent, FormEvent, InputHTMLAttributes } from 'react';
import { presetLabel } from '../core/audit/presets';
import { formatBytes, formatNumber } from '../core/utils/hash';
import { SAMPLE_PROJECTS } from '../samples/manifest';
import { useAppStore } from '../state/store';

const directoryProps = { webkitdirectory: '', directory: '' } as unknown as InputHTMLAttributes<HTMLInputElement>;

/** 分享链接里的 ?repo= 只用于预填表单，页面加载时不会自动发起网络请求。 */
function initialRepoInput(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  return params.get('repo') ?? hashParams.get('repo') ?? '';
}

export function AccessBar() {
  const phase = useAppStore((state) => state.phase);
  const source = useAppStore((state) => state.source);
  const files = useAppStore((state) => state.files);
  const dependencies = useAppStore((state) => state.dependencies);
  const checkedIds = useAppStore((state) => state.checkedIds);
  const rulePreset = useAppStore((state) => state.rulePreset);
  const semanticStatus = useAppStore((state) => state.semanticStatus);
  const semanticAvailability = useAppStore((state) => state.semanticAvailability);
  const ingestFolder = useAppStore((state) => state.ingestFolder);
  const ingestZip = useAppStore((state) => state.ingestZip);
  const ingestGithubRepo = useAppStore((state) => state.ingestGithubRepo);
  const loadSample = useAppStore((state) => state.loadSample);
  const reset = useAppStore((state) => state.reset);
  const runSemanticAudit = useAppStore((state) => state.runSemanticAudit);
  const compileContract = useAppStore((state) => state.compileContract);
  const setTab = useAppStore((state) => state.setTab);
  const setOverlay = useAppStore((state) => state.setOverlay);

  const folderRef = useRef<HTMLInputElement>(null);
  const zipRef = useRef<HTMLInputElement>(null);
  const [menu, setMenu] = useState<'none' | 'project' | 'more'>(
    initialRepoInput().length > 0 ? 'project' : 'none',
  );
  const [githubOpen, setGithubOpen] = useState(initialRepoInput().length > 0);
  const [githubValue, setGithubValue] = useState(initialRepoInput);
  const [shareState, setShareState] = useState<'idle' | 'copied' | 'manual'>('idle');

  const busy = phase === 'ingesting' || phase === 'parsing';
  const ready = phase === 'ready' && files.length > 0;
  const totalBytes = files.reduce((sum, file) => sum + file.bytes, 0);

  const closeMenu = () => {
    setMenu('none');
    setGithubOpen(false);
    setShareState('idle');
  };

  const shareUrl = source?.repo
    ? `${window.location.origin}${window.location.pathname}?repo=${encodeURIComponent(source.repo)}`
    : source?.sampleId
      ? `${window.location.origin}${window.location.pathname}?sample=${encodeURIComponent(source.sampleId)}`
      : `${window.location.origin}${window.location.pathname}`;

  const copyShare = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareState('copied');
      window.setTimeout(() => setShareState('idle'), 1600);
    } catch {
      setShareState('manual');
    }
  };

  const onFolder = async (event: ChangeEvent<HTMLInputElement>) => {
    const list = event.target.files;
    event.target.value = '';
    closeMenu();
    if (list && list.length > 0) await ingestFolder(list);
  };

  const onZip = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    closeMenu();
    if (file) await ingestZip(file);
  };

  const onGithub = async (event: FormEvent) => {
    event.preventDefault();
    const value = githubValue.trim();
    if (!value) return;
    closeMenu();
    await ingestGithubRepo(value);
  };

  const semanticLabel =
    semanticStatus === 'running'
      ? '深诊中'
      : semanticStatus === 'done'
        ? '深诊完成'
        : semanticStatus === 'error'
          ? '深诊重试'
          : '语义深诊';

  const semanticHint =
    semanticAvailability === 'unavailable'
      ? '服务端未配置深诊代理：Layer 0 仍可完整使用'
      : semanticAvailability === 'checking'
        ? '正在检查深诊代理可用性'
        : 'AST 预切片后请求同源代理，源码不上传';

  return (
    <header className="access-bar v3">
      <button className="brand" type="button" title="返回首页" aria-label="返回首页" onClick={() => reset()}>
        <span className="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <circle cx="12" cy="12" r="7.2" />
            <circle cx="12" cy="12" r="2.2" />
            <path d="M12 2.2v3.2M12 18.6v3.2M2.2 12h3.2M18.6 12h3.2" />
          </svg>
        </span>
        <span className="brand-words">
          <span className="brand-name">码镜</span>
          <span className="brand-sub">VibeLens</span>
        </span>
      </button>

      <div className="project-switch">
        <button
          className={`project-pill${menu === 'project' ? ' open' : ''}`}
          type="button"
          aria-haspopup="menu"
          aria-expanded={menu === 'project'}
          onClick={() => setMenu(menu === 'project' ? 'none' : 'project')}
        >
          <span className="pill-dot" aria-hidden="true" />
          <span className="pill-words">
            <span className="pill-title">{source?.label ?? '选择项目或内置样本'}</span>
            <span className="pill-sub">
              {source
                ? `${formatNumber(files.length)} 文件 · ${formatBytes(totalBytes)} · ${dependencies.length} 依赖`
                : '文件夹 / ZIP / GitHub / 样本'}
            </span>
          </span>
          <span className="pill-barcode" aria-hidden="true" />
          <span className="pill-caret" aria-hidden="true">
            {menu === 'project' ? '▴' : '▾'}
          </span>
        </button>

        {menu === 'project' && (
          <div className="bar-popover project-popover" role="menu">
            {source && (
              <button
                className="popover-home"
                type="button"
                role="menuitem"
                onClick={() => {
                  closeMenu();
                  reset();
                }}
              >
                <span aria-hidden="true">←</span>
                返回首页
              </button>
            )}
            <div className="popover-section">接入项目</div>
            <div className="popover-actions">
              <button type="button" disabled={busy} onClick={() => folderRef.current?.click()}>
                文件夹
              </button>
              <button type="button" disabled={busy} onClick={() => zipRef.current?.click()}>
                ZIP
              </button>
              <button type="button" disabled={busy} onClick={() => setGithubOpen((value) => !value)}>
                GitHub
              </button>
            </div>
            {githubOpen && (
              <form className="popover-row" onSubmit={onGithub}>
                <input
                  className="text-input"
                  value={githubValue}
                  onChange={(event) => setGithubValue(event.target.value)}
                  placeholder="owner/repo 或 github.com/owner/repo"
                  aria-label="GitHub 仓库地址"
                  autoFocus
                />
                <button className="btn primary" type="submit">
                  读取
                </button>
              </form>
            )}
            {githubOpen && <div className="popover-hint">只读公开仓库；未认证 API 限额 60 次/小时。</div>}

            <div className="popover-section">内置样本</div>
            <div className="sample-menu">
              {SAMPLE_PROJECTS.map((sample, index) => (
                <button
                  key={sample.id}
                  type="button"
                  onClick={() => {
                    closeMenu();
                    void loadSample(sample.id);
                  }}
                >
                  <span className="sample-key mono">{index + 1}</span>
                  <span className="sample-words">
                    <span>{sample.title}</span>
                    <span className="sample-caption">{sample.stack}</span>
                  </span>
                </button>
              ))}
            </div>

            {source && (
              <div className="popover-source">
                <div className="popover-section">数据源</div>
                <dl>
                  <div>
                    <dt>来源</dt>
                    <dd>{source.kind}</dd>
                  </div>
                  <div>
                    <dt>文件</dt>
                    <dd className="mono">{formatNumber(files.length)}</dd>
                  </div>
                  <div>
                    <dt>体量</dt>
                    <dd className="mono">{formatBytes(totalBytes)}</dd>
                  </div>
                  <div>
                    <dt>规则集</dt>
                    <dd>{presetLabel(rulePreset)}</dd>
                  </div>
                </dl>
                {source.detail && <p>{source.detail}</p>}
                <div className="share-row">
                  <button className="btn tiny quiet" type="button" onClick={() => void copyShare()}>
                    {shareState === 'copied' ? '链接已复制' : '复制分享链接'}
                  </button>
                  {shareState === 'manual' && (
                    <input
                      className="text-input"
                      readOnly
                      value={shareUrl}
                      aria-label="分享链接"
                      onFocus={(event) => event.currentTarget.select()}
                    />
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="access-actions">
        <button
          className="icon-btn demo-btn"
          type="button"
          title="60 秒闭环演示"
          aria-label="60 秒闭环演示"
          onClick={() => setOverlay('guide')}
        >
          演示
        </button>
        <button
          className={`icon-btn more-btn${menu === 'more' ? ' open' : ''}`}
          type="button"
          title="更多"
          aria-label="更多"
          aria-haspopup="menu"
          aria-expanded={menu === 'more'}
          onClick={() => setMenu(menu === 'more' ? 'none' : 'more')}
        >
          <span className="more-label">更多</span>
          <span className="more-dots" aria-hidden="true">
            ···
          </span>
        </button>
        {menu === 'more' && (
          <div className="bar-popover more-popover" role="menu">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                closeMenu();
                setOverlay('rules');
              }}
            >
              <span>规则与扩展</span>
              <span className="menu-caption">{presetLabel(rulePreset)}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                closeMenu();
                setOverlay('passport');
              }}
            >
              <span>上线健康护照</span>
              <span className="menu-caption">五维就绪分</span>
            </button>
            <div className="menu-keys">
              <span className="popover-section">快捷键</span>
              <div>
                <kbd>R</kbd> 重置画布
              </div>
              <div>
                <kbd>1</kbd>
                <kbd>2</kbd>
                <kbd>3</kbd> 切换样本
              </div>
              <div>
                <kbd>Esc</kbd> 关闭浮层
              </div>
            </div>
          </div>
        )}

        <span className="action-sep" aria-hidden="true" />

        <button
          className={`btn semantic-btn${semanticStatus === 'done' ? ' done' : ''}`}
          type="button"
          disabled={!ready || semanticStatus === 'running'}
          title={semanticHint}
          onClick={() => void runSemanticAudit()}
        >
          <i
            className={`btn-led ${
              semanticStatus === 'running'
                ? 'running'
                : semanticStatus === 'done'
                  ? 'done'
                  : semanticStatus === 'error'
                    ? 'error'
                    : semanticAvailability === 'unavailable'
                      ? 'off'
                      : 'idle'
            }`}
            aria-hidden="true"
          />
          {semanticLabel}
        </button>
        <button
          className="btn primary"
          type="button"
          disabled={!ready}
          title={checkedIds.length > 0 ? `编译 ${checkedIds.length} 项已勾选修复的 TRAE 契约` : '先在缺陷列表勾选修复项'}
          onClick={() => {
            if (checkedIds.length > 0) compileContract();
            else setTab('contract');
          }}
        >
          导出契约
          {checkedIds.length > 0 && <span className="btn-badge mono">{checkedIds.length}</span>}
        </button>
      </div>

      <input ref={folderRef} type="file" multiple hidden {...directoryProps} onChange={onFolder} />
      <input ref={zipRef} type="file" accept=".zip,application/zip" hidden onChange={onZip} />

      {menu !== 'none' && <button className="menu-scrim" type="button" aria-label="关闭菜单" onClick={closeMenu} />}
    </header>
  );
}
