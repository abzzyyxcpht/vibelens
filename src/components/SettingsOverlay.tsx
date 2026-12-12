import { useEffect, useState } from 'react';
import { forgetWorkspaces } from '../state/workspaceHistory';
import { notify } from '../state/toast';
import { useDialogFocus } from './useDialogFocus';
import { Icon, type IconName } from './icons';
import { formatKeys, SHORTCUTS } from '../core/shortcuts';
import { useAppStore } from '../state/store';

type Density = 'comfortable' | 'compact';
type Motion = 'full' | 'reduced';
type CodeSize = '12' | '13' | '14';
type SettingsTab = 'appearance' | 'display' | 'workspace' | 'privacy' | 'shortcuts' | 'about';

const DENSITY_KEY = 'vibelens.density';
const MOTION_KEY = 'vibelens.motion';
const CODE_SIZE_KEY = 'vibelens.codeSize';

const TABS: { id: SettingsTab; label: string }[] = [
  { id: 'appearance', label: '外观' },
  { id: 'display', label: '字体与显示' },
  { id: 'workspace', label: '工作区' },
  { id: 'privacy', label: '分析与隐私' },
  { id: 'shortcuts', label: '快捷键' },
  { id: 'about', label: '关于' },
];

const TAB_ICONS: Record<SettingsTab, IconName> = {
  appearance: 'sun', display: 'monitor', workspace: 'layers', privacy: 'shield', shortcuts: 'keyboard', about: 'info',
};

function readSetting<T extends string>(key: string, fallback: T, values: T[]): T {
  try {
    const value = localStorage.getItem(key) as T | null;
    if (value && values.includes(value)) return value;
  } catch {
    /* 隐私模式下使用默认值 */
  }
  return fallback;
}

/**
 * 设置面板：按任务分为外观、字体与显示、工作区、分析与隐私、快捷键、关于。
 * 所有偏好只写入 localStorage；不发送到任何服务端。
 */
export function SettingsOverlay() {
  const { ref: dialogRef, trapTab } = useDialogFocus<HTMLDivElement>('.settings-tab.active');
  const setOverlay = useAppStore((state) => state.setOverlay);
  const theme = useAppStore((state) => state.theme);
  const setTheme = useAppStore((state) => state.setTheme);
  const setView = useAppStore((state) => state.setView);
  const desktop = useAppStore((state) => state.desktop);
  const setWatching = useAppStore((state) => state.setWatching);
  const refreshDesktopProject = useAppStore((state) => state.refreshDesktopProject);
  const [tab, setTab] = useState<SettingsTab>('appearance');
  const [density, setDensity] = useState<Density>(() =>
    readSetting<Density>(DENSITY_KEY, 'comfortable', ['comfortable', 'compact']),
  );
  const [motion, setMotion] = useState<Motion>(() =>
    readSetting<Motion>(MOTION_KEY, 'full', ['full', 'reduced']),
  );
  const [codeSize, setCodeSize] = useState<CodeSize>(() =>
    readSetting<CodeSize>(CODE_SIZE_KEY, '13', ['12', '13', '14']),
  );
  const [version, setVersion] = useState<string>('0.2.1');

  useEffect(() => {
    document.documentElement.dataset.density = density;
    try {
      localStorage.setItem(DENSITY_KEY, density);
    } catch {
      /* 本地存储不可用时仅本次生效 */
    }
  }, [density]);

  useEffect(() => {
    document.documentElement.dataset.motion = motion;
    try {
      localStorage.setItem(MOTION_KEY, motion);
    } catch {
      /* 本地存储不可用时仅本次生效 */
    }
  }, [motion]);

  useEffect(() => {
    document.documentElement.dataset.codeSize = codeSize;
    try {
      localStorage.setItem(CODE_SIZE_KEY, codeSize);
    } catch {
      /* 本地存储不可用时仅本次生效 */
    }
  }, [codeSize]);

  useEffect(() => {
    const bridge = typeof window !== 'undefined' ? window.vibelens : undefined;
    if (!bridge) return;
    void bridge
      .appInfo()
      .then((info) => setVersion(info.version))
      .catch(() => {
        /* 版本读取失败时保留默认值 */
      });
  }, []);

  const resetPreferences = () => {
    setDensity('comfortable');
    setMotion('full');
    setCodeSize('13');
    try {
      localStorage.removeItem(DENSITY_KEY);
      localStorage.removeItem(MOTION_KEY);
      localStorage.removeItem(CODE_SIZE_KEY);
    } catch {
      /* 本地存储不可用时只重置当前会话 */
    }
    setTheme('system');
    setView('overview');
  };

  return (
    <div
      className="vl-overlay settings-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) setOverlay('none');
      }}
    >
      <div className="settings-card" ref={dialogRef} onKeyDown={trapTab} tabIndex={-1} role="dialog" aria-modal="true" aria-label="设置">
        <header className="settings-head">
          <div>
            <h2>设置</h2>

          </div>
          <button
            className="settings-close"
            type="button"
            aria-label="关闭设置"
            onClick={() => setOverlay('none')}
          >
            <svg viewBox="0 0 14 14" fill="none" aria-hidden="true">
              <path d="M3 3l8 8M11 3l-8 8" />
            </svg>
          </button>
        </header>

        <nav className="settings-tabs" role="tablist" aria-label="设置分类">
          {TABS.map((item) => (
            <button
              key={item.id}
              className={`settings-tab${tab === item.id ? ' active' : ''}`}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              tabIndex={tab === item.id ? 0 : -1}
              onKeyDown={(event) => {
                const offset = ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 0;
                if (!offset) return;
                event.preventDefault();
                const index = (TABS.indexOf(item) + offset + TABS.length) % TABS.length;
                setTab(TABS[index].id);
                dialogRef.current?.querySelectorAll<HTMLButtonElement>('.settings-tab')[index]?.focus();
              }}
              onClick={() => setTab(item.id)}
            >
              <Icon name={TAB_ICONS[item.id]} />{item.label}
            </button>
          ))}
        </nav>

        <div className="settings-body">
          {tab === 'appearance' && (
            <section className="settings-section">
              <div className="settings-section-head">
                <span className="view-kicker">外观</span>
              </div>
              <div className="setting-row">
                <div className="setting-copy">
                  <b>主题</b>
                  <span>画廊为暖纸浅色，暗室为低照度深色，跟随系统时自动切换。</span>
                </div>
                <div className="segmented" role="group" aria-label="主题">
                  <button
                    type="button"
                    className={theme === 'gallery' ? 'active' : ''}
                    onClick={() => setTheme('gallery')}
                  >
                    浅色
                  </button>
                  <button
                    type="button"
                    className={theme === 'darkroom' ? 'active' : ''}
                    onClick={() => setTheme('darkroom')}
                  >
                    深色
                  </button>
                  <button
                    type="button"
                    className={theme === 'system' ? 'active' : ''}
                    onClick={() => setTheme('system')}
                  >
                    跟随系统
                  </button>
                </div>
              </div>
              <div className="setting-row">
                <div className="setting-copy">
                  <b>动态效果</b>
                  <span>关闭后移除页面进入、光圈与悬停位移；遵循系统「减少动态效果」。</span>
                </div>
                <div className="segmented" role="group" aria-label="动态效果">
                  <button
                    type="button"
                    className={motion === 'full' ? 'active' : ''}
                    onClick={() => setMotion('full')}
                  >
                    完整
                  </button>
                  <button
                    type="button"
                    className={motion === 'reduced' ? 'active' : ''}
                    onClick={() => setMotion('reduced')}
                  >
                    精简
                  </button>
                </div>
              </div>
            </section>
          )}

          {tab === 'display' && (
            <section className="settings-section">
              <div className="settings-section-head">
                <span className="view-kicker">字体与显示</span>
              </div>
              <div className="setting-row">
                <div className="setting-copy">
                  <b>界面密度</b>
                  <span>紧凑模式缩小标题、列表行与面板留白，适合小窗口。</span>
                </div>
                <div className="segmented" role="group" aria-label="界面密度">
                  <button
                    type="button"
                    className={density === 'comfortable' ? 'active' : ''}
                    onClick={() => setDensity('comfortable')}
                  >
                    舒适
                  </button>
                  <button
                    type="button"
                    className={density === 'compact' ? 'active' : ''}
                    onClick={() => setDensity('compact')}
                  >
                    紧凑
                  </button>
                </div>
              </div>
              <div className="setting-row">
                <div className="setting-copy">
                  <b>代码字号</b>
                  <span>只影响源码显微镜、Diff 与契约预览，不改变界面正文。</span>
                </div>
                <div className="segmented" role="group" aria-label="代码字号">
                  {(['12', '13', '14'] as CodeSize[]).map((size) => (
                    <button
                      key={size}
                      type="button"
                      className={codeSize === size ? 'active' : ''}
                      onClick={() => setCodeSize(size)}
                    >
                      {size}px
                    </button>
                  ))}
                </div>
              </div>
              <p className="settings-note">
                中文使用系统 Noto Sans SC / MiSans / PingFang / 微软雅黑回退，英文与数字使用自托管 Geist，代码使用 Geist Mono；不依赖在线字体服务。
              </p>
            </section>
          )}

          {tab === 'workspace' && (
            <section className="settings-section">
              <div className="settings-section-head">
                <span className="view-kicker">工作区</span>
              </div>
              <div className="setting-row">
                <div className="setting-copy">
                  <b>最近项目与阅读位置</b>
                  <span>最近六个项目的页面、选中文件、风险位置与类别筛选保存在本机。重新导入时按当前扫描恢复。</span>
                </div>
                <button className="btn tiny" type="button" onClick={() => { forgetWorkspaces(); notify('已清除最近项目与阅读位置'); }}>清除记录</button>
              </div>
              <div className="setting-row">
                <div className="setting-copy">
                  <b>架构分栏</b>
                  <span>拖动画布与右侧面板之间的分隔条调整宽度，双击分隔条恢复 400px。</span>
                </div>
                <span className="settings-badge">340–640px</span>
              </div>
              {desktop && (
                <div className="setting-row">
                  <div className="setting-copy">
                    <b>{desktop.watching ? '文件监听开启' : '文件监听暂停'}</b>
                    <span className="mono settings-path" title={desktop.root}>
                      {desktop.root}
                    </span>
                  </div>
                  <div className="settings-actions">
                    <button className="btn" type="button" onClick={() => void setWatching(!desktop.watching)}>
                      {desktop.watching ? '暂停监听' : '恢复监听'}
                    </button>
                    <button className="btn" type="button" onClick={() => void refreshDesktopProject()}>
                      完整复检
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}

          {tab === 'privacy' && (
            <section className="settings-section">
              <div className="settings-section-head">
                <span className="view-kicker">分析与隐私</span>
              </div>
              <div className="privacy-list">
                <div>
                  <b>本地 AST 解析</b>
                  <span>源码只在浏览器 Web Worker 内解析，不上传。</span>
                  <em>离线可用</em>
                </div>
                <div>
                  <b>规则审计</b>
                  <span>基础规则在本机运行，无需 API Key。</span>
                  <em>离线可用</em>
                </div>
                <div>
                  <b>供应链核验</b>
                  <span>只向 OSV.dev / deps.dev / npm Registry 发送包名与版本；失败时使用离线兜底。</span>
                  <em>需要网络</em>
                </div>
                <div>
                  <b>语义深诊</b>
                  <span>手动启动后，向同源代理及配置的模型发送项目名、路径、调用类型与规则位置。源码和摘录留在本机。</span>
                  <em>可选</em>
                </div>
              </div>
              <p className="settings-note">
                模拟推演与 AI 研判均标注来源。基础健康快照只记录真实的规则扫描与供应链核验结果。
              </p>
            </section>
          )}

          {tab === 'shortcuts' && (
            <section className="settings-section">
              <div className="settings-section-head">
                <span className="view-kicker">快捷键</span>
              </div>
              <ul className="shortcut-list">
                {SHORTCUTS.map((shortcut) => (
                  <li key={shortcut.label}>
                    <span>{shortcut.label}</span>
                    <span className="shortcut-keys">
                      <kbd>{formatKeys(shortcut.keys)}</kbd>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {tab === 'about' && (
            <section className="settings-section">
              <div className="settings-section-head">
                <span className="view-kicker">关于</span>
              </div>
              <div className="setting-row">
                <div className="setting-copy">
                  <b>码镜 VibeLens {version}</b>
                  <span>端侧代码架构透视、风险锚定、影响范围分析与 TRAE 修复契约工作台。</span>
                </div>
                <span className="settings-badge">本地优先</span>
              </div>
              <p className="settings-note">
                源码不出浏览器 · Layer 0 零 Key · 基础分析断网可用 · 确定性输出。语义深诊为可选增强，需要服务端配置。
              </p>
            </section>
          )}
        </div>

        <footer className="settings-foot">
          <span className="mono">偏好保存在本机</span>
          <div className="settings-foot-actions">
            <button className="btn quiet" type="button" onClick={resetPreferences}>
              重置外观与视图
            </button>
            <button className="btn primary" type="button" onClick={() => setOverlay('none')}>
              完成
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
