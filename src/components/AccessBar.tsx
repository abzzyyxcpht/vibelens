import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent, InputHTMLAttributes } from 'react';
import { isProviderReady } from '../core/agent/providers';
import { presetLabel } from '../core/audit/presets';
import { formatKeys } from '../core/shortcuts';
import { formatBytes, formatNumber } from '../core/utils/hash';
import { SAMPLE_PROJECTS } from '../samples/manifest';
import { resolvedTheme, toggledTheme, useAppStore } from '../state/store';
import { Icon } from './icons';
import { BrandMark } from './BrandMark';

const directoryProps = { webkitdirectory: '', directory: '' } as unknown as InputHTMLAttributes<HTMLInputElement>;
/** 顶栏里的命令面板键帽：Windows / Linux 显示 Ctrl+K，macOS 显示 ⌘K。 */
const PALETTE_KEYS = formatKeys('Ctrl+K');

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
  const bindDesktopProject = useAppStore((state) => state.bindDesktopProject);
  const setWatching = useAppStore((state) => state.setWatching);
  const refreshDesktopProject = useAppStore((state) => state.refreshDesktopProject);
  const desktop = useAppStore((state) => state.desktop);
  const desktopAvailable = typeof window !== 'undefined' && Boolean(window.vibelens?.isDesktop);
  const runSemanticAudit = useAppStore((state) => state.runSemanticAudit);
  const compileContract = useAppStore((state) => state.compileContract);
  const setTab = useAppStore((state) => state.setTab);
  const setView = useAppStore((state) => state.setView);
  const setOverlay = useAppStore((state) => state.setOverlay);
  const openSettings = useAppStore((state) => state.openSettings);
  const modelConfig = useAppStore((state) => state.modelConfig);
  const theme = useAppStore((state) => state.theme);
  const setTheme = useAppStore((state) => state.setTheme);

  const folderRef = useRef<HTMLInputElement>(null);
  const zipRef = useRef<HTMLInputElement>(null);
  const [menu, setMenu] = useState<'none' | 'project' | 'more'>(
    initialRepoInput().length > 0 ? 'project' : 'none',
  );
  const [githubOpen, setGithubOpen] = useState(initialRepoInput().length > 0);
  const [githubValue, setGithubValue] = useState(initialRepoInput);
  const [shareState, setShareState] = useState<'idle' | 'copied' | 'manual'>('idle');
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    const bridge = typeof window !== 'undefined' ? window.vibelens : undefined;
    if (!bridge) return;
    let cancelled = false;
    void bridge
      .windowState()
      .then((state) => {
        if (!cancelled) setMaximized(state.maximized);
      })
      .catch(() => {
        /* 窗口状态读取失败时保持普通态 */
      });
    const off = bridge.onWindowState((state) => setMaximized(state.maximized));
    return () => {
      cancelled = true;
      off();
    };
  }, []);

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
    closeMenu();
    if (list && list.length > 0) await ingestFolder(list);
    event.target.value = '';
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
        : '联网发送文件路径、结构计数和规则位置，源码留在本机';

  return (
    <header
      className="access-bar"
      onDoubleClick={(event) => {
        const target = event.target as HTMLElement;
        if (target.closest('button, input, a, .project-switch, .window-controls')) return;
        void window.vibelens?.windowControl('maximize').then((state) => setMaximized(state.maximized));
      }}
    >
      <button className="brand" type="button" title="返回首页" aria-label="返回首页" onClick={() => reset()}>
        <BrandMark />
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
                ? `${formatNumber(files.length)} 文件 · ${formatBytes(totalBytes)} · ${dependencies.length} 依赖${
                    desktop ? (desktop.watching ? ' · 监听中' : ' · 监听暂停') : ''
                  }`
                : '文件夹 / ZIP / GitHub / 样本'}
            </span>
          </span>
          <span className="pill-barcode" aria-hidden="true" />
          <span className={`pill-caret${menu === 'project' ? ' open' : ''}`} aria-hidden="true">
            <svg viewBox="0 0 10 10" fill="none">
              <path d="m2.2 3.8 2.8 2.8 2.8-2.8" />
            </svg>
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
        {desktopAvailable && (
          <button
            className={`watch-chip${desktop ? (desktop.watching ? ' on' : '') : ''}`}
            type="button"
            title={desktop ? (desktop.watching ? '暂停文件监听' : '恢复文件监听') : '绑定本地项目'}
            onClick={() => {
              if (!desktop) void bindDesktopProject();
              else void setWatching(!desktop.watching);
            }}
          >
            <i className="watch-dot" aria-hidden="true" />
            <span>{desktop ? (desktop.watching ? '监听中' : '已暂停') : '绑定项目'}</span>
          </button>
        )}
        {desktopAvailable && desktop && (
          <button
            className="icon-btn"
            type="button"
            title="完整复检当前项目"
            aria-label="完整复检当前项目"
            onClick={() => void refreshDesktopProject()}
          >
            复检
          </button>
        )}
        <button
          className="icon-btn palette-btn"
          type="button"
          title={`命令面板 (${PALETTE_KEYS})`}
          aria-label="命令面板"
          onClick={() => setOverlay('palette')}
        >
          <Icon name="search" /><span>全局搜索</span><kbd>{PALETTE_KEYS}</kbd>
        </button>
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
          className="icon-btn theme-btn"
          type="button"
          title={resolvedTheme(theme) === 'gallery' ? '切换到暗室主题' : '切换到画廊主题'}
          aria-label="切换主题"
          onClick={() => setTheme(toggledTheme(theme))}
        >
          <i className={`theme-swatch ${resolvedTheme(theme)}`} aria-hidden="true" />
          <span className="theme-label">{resolvedTheme(theme) === 'gallery' ? '深色' : '浅色'}</span>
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
                setOverlay('palette');
              }}
            >
              <span>命令面板</span>
              <span className="menu-caption">Ctrl+K</span>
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
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                closeMenu();
                openSettings('model');
              }}
            >
              <span>模型供应商</span>
              <span className="menu-caption">
                {isProviderReady(modelConfig) ? modelConfig.model : '配置模型'}
              </span>
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={!ready || semanticStatus === 'running'}
              title={semanticHint}
              onClick={() => {
                closeMenu();
                void runSemanticAudit();
              }}
            >
              <span>{semanticLabel}</span>
              <span className="menu-caption">
                {semanticStatus === 'done'
                  ? '已完成'
                  : semanticStatus === 'running'
                    ? '进行中'
                    : semanticStatus === 'error'
                      ? '重试'
                      : '可选增强'}
              </span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                closeMenu();
                openSettings('appearance');
              }}
            >
              <span>设置</span>
              <span className="menu-caption">外观 / 模型 / 显示</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                closeMenu();
                setTheme(toggledTheme(theme));
              }}
            >
              <span>{resolvedTheme(theme) === 'gallery' ? '切换到暗室主题' : '切换到画廊主题'}</span>
              <span className="menu-caption">{resolvedTheme(theme) === 'gallery' ? 'Darkroom' : 'Gallery'}</span>
            </button>
            <div className="menu-keys">
              <span className="popover-section">快捷键</span>
              <div>
                <kbd>R</kbd> 重置画布
              </div>
              <div>
                <kbd>1</kbd>
                <kbd>2</kbd>
                <kbd>3</kbd>
                <kbd>4</kbd> 切换样本
              </div>
              <div>
                <kbd>Esc</kbd> 关闭浮层
              </div>
            </div>
          </div>
        )}

        <span className="action-sep" aria-hidden="true" />

        <button
          className="btn primary"
          type="button"
          disabled={!ready}
          hidden={!ready}
          title={checkedIds.length > 0 ? `编译 ${checkedIds.length} 项已勾选修复的 TRAE 契约` : '先在缺陷列表勾选修复项'}
          onClick={() => {
            if (checkedIds.length > 0) compileContract();
            else {
              setView('repair');
              setTab('contract');
            }
          }}
        >
          {checkedIds.length ? '编译契约' : '修复工作台'}
          {checkedIds.length > 0 && <span className="btn-badge mono">{checkedIds.length}</span>}
        </button>
        {desktopAvailable && (
          <div className="window-controls" aria-label="窗口控制">
            <button
              type="button"
              title="最小化"
              aria-label="最小化"
              onClick={() => void window.vibelens?.windowControl('minimize')}
            >
              <svg viewBox="0 0 12 12" fill="none" aria-hidden="true">
                <path d="M1.5 6h9" />
              </svg>
            </button>
            <button
              type="button"
              title={maximized ? '还原' : '最大化'}
              aria-label={maximized ? '还原窗口' : '最大化窗口'}
              onClick={() => {
                void window.vibelens?.windowControl('maximize').then((state) => setMaximized(state.maximized));
              }}
            >
              <svg viewBox="0 0 12 12" fill="none" aria-hidden="true">
                {maximized ? (
                  <>
                    <rect x="3.6" y="1.6" width="6.8" height="6.8" rx="0.8" />
                    <path d="M1.6 4.4v6h6" />
                  </>
                ) : (
                  <rect x="1.6" y="1.6" width="8.8" height="8.8" rx="0.8" />
                )}
              </svg>
            </button>
            <button
              className="close"
              type="button"
              title="关闭"
              aria-label="关闭"
              onClick={() => void window.vibelens?.windowControl('close')}
            >
              <svg viewBox="0 0 12 12" fill="none" aria-hidden="true">
                <path d="M2 2l8 8M10 2l-8 8" />
              </svg>
            </button>
          </div>
        )}
      </div>

      <input ref={folderRef} id="open-project-folder" type="file" multiple hidden {...directoryProps} onChange={onFolder} />
      <input ref={zipRef} id="open-project-zip" type="file" accept=".zip,application/zip" hidden onChange={onZip} />

      {menu !== 'none' && <button className="menu-scrim" type="button" aria-label="关闭菜单" onClick={closeMenu} />}
    </header>
  );
}
