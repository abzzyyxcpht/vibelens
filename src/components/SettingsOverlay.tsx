import { useEffect, useState } from 'react';
import { useAppStore } from '../state/store';

type Density = 'comfortable' | 'compact';
type Motion = 'full' | 'reduced';

const DENSITY_KEY = 'vibelens.density';
const MOTION_KEY = 'vibelens.motion';

function readSetting<T extends string>(key: string, fallback: T, values: T[]): T {
  try {
    const value = localStorage.getItem(key) as T | null;
    if (value && values.includes(value)) return value;
  } catch {
    /* 隐私模式下使用默认值 */
  }
  return fallback;
}

export function SettingsOverlay() {
  const setOverlay = useAppStore((state) => state.setOverlay);
  const theme = useAppStore((state) => state.theme);
  const setTheme = useAppStore((state) => state.setTheme);
  const setView = useAppStore((state) => state.setView);
  const desktop = useAppStore((state) => state.desktop);
  const setWatching = useAppStore((state) => state.setWatching);
  const refreshDesktopProject = useAppStore((state) => state.refreshDesktopProject);
  const [density, setDensity] = useState<Density>(() =>
    readSetting<Density>(DENSITY_KEY, 'comfortable', ['comfortable', 'compact']),
  );
  const [motion, setMotion] = useState<Motion>(() =>
    readSetting<Motion>(MOTION_KEY, 'full', ['full', 'reduced']),
  );
  const [version, setVersion] = useState<string>('0.1.0');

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
    try {
      localStorage.removeItem(DENSITY_KEY);
      localStorage.removeItem(MOTION_KEY);
    } catch {
      /* 本地存储不可用时只重置当前会话 */
    }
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
      <div className="settings-card" role="dialog" aria-modal="true" aria-label="设置">
        <header className="settings-head">
          <div>
            <span className="view-kicker">PREFERENCES / 07</span>
            <h2>设置</h2>
            <p>外观、动效与本地项目行为。所有选项保存在本机。</p>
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

        <div className="settings-body">
          <section className="settings-section">
            <div className="settings-section-head">
              <span className="view-kicker">APPEARANCE</span>
              <span className="mono">01</span>
            </div>

            <div className="setting-row">
              <div className="setting-copy">
                <b>主题</b>
                <span>画廊是暖纸浅色，暗室是低照度深色。</span>
              </div>
              <div className="segmented" role="group" aria-label="主题">
                <button
                  type="button"
                  className={theme === 'gallery' ? 'active' : ''}
                  onClick={() => setTheme('gallery')}
                >
                  Gallery
                </button>
                <button
                  type="button"
                  className={theme === 'darkroom' ? 'active' : ''}
                  onClick={() => setTheme('darkroom')}
                >
                  Darkroom
                </button>
              </div>
            </div>

            <div className="setting-row">
              <div className="setting-copy">
                <b>动态效果</b>
                <span>关闭后移除页面进入、光圈与悬停位移。</span>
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

            <div className="setting-row">
              <div className="setting-copy">
                <b>界面密度</b>
                <span>紧凑模式缩小标题、列表行与面板留白。</span>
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
          </section>

          {desktop && (
            <section className="settings-section">
              <div className="settings-section-head">
                <span className="view-kicker">LOCAL PROJECT</span>
                <span className="mono">02</span>
              </div>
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
            </section>
          )}

          <section className="settings-section">
            <div className="settings-section-head">
              <span className="view-kicker">ABOUT</span>
              <span className="mono">03</span>
            </div>
            <div className="setting-row">
              <div className="setting-copy">
                <b>码镜 VibeLens {version}</b>
                <span>端侧 AST 引擎 · 确定性规则 · 源码不上传。</span>
              </div>
              <span className="settings-badge mono">LOCAL-FIRST</span>
            </div>
          </section>
        </div>

        <footer className="settings-foot">
          <span className="mono">Esc 关闭 · 设置只写入 localStorage</span>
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
