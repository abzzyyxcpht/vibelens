import { useEffect, useState } from 'react';
import {
  clearModelProviderSecret,
  defaultModelConfig,
  getPreset,
  isProviderReady,
  normalizeEndpointUrl,
  PROVIDER_PRESETS,
  type ModelProtocol,
  type ModelProviderConfig,
  type ModelTransport,
} from '../core/agent/providers';
import { testAgentProvider, type ProviderTestResult } from '../core/providers/agentClient';
import { forgetWorkspaces } from '../state/workspaceHistory';
import { notify } from '../state/toast';
import { useDialogFocus } from './useDialogFocus';
import { Icon, type IconName } from './icons';
import { formatKeys, SHORTCUTS } from '../core/shortcuts';
import { useAppStore } from '../state/store';
import type { SettingsTabId } from '../state/storeTypes';

type Density = 'comfortable' | 'compact';
type Motion = 'full' | 'reduced';
type CodeSize = '12' | '13' | '14';

const DENSITY_KEY = 'vibelens.density';
const MOTION_KEY = 'vibelens.motion';
const CODE_SIZE_KEY = 'vibelens.codeSize';

const TABS: { id: SettingsTabId; label: string }[] = [
  { id: 'appearance', label: '外观' },
  { id: 'model', label: '模型供应商' },
  { id: 'display', label: '字体与显示' },
  { id: 'workspace', label: '工作区' },
  { id: 'privacy', label: '分析与隐私' },
  { id: 'shortcuts', label: '快捷键' },
  { id: 'about', label: '关于' },
];

const TAB_ICONS: Record<SettingsTabId, IconName> = {
  appearance: 'sun',
  model: 'zap',
  display: 'monitor',
  workspace: 'layers',
  privacy: 'shield',
  shortcuts: 'keyboard',
  about: 'info',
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
  const initialTab = useAppStore((state) => state.settingsTab);
  const modelConfig = useAppStore((state) => state.modelConfig);
  const setModelConfig = useAppStore((state) => state.setModelConfig);
  const [tab, setTab] = useState<SettingsTabId>(initialTab);
  const [draft, setDraft] = useState<ModelProviderConfig>(() => modelConfig);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ProviderTestResult | null>(null);
  const [density, setDensity] = useState<Density>(() =>
    readSetting<Density>(DENSITY_KEY, 'comfortable', ['comfortable', 'compact']),
  );
  const [motion, setMotion] = useState<Motion>(() =>
    readSetting<Motion>(MOTION_KEY, 'full', ['full', 'reduced']),
  );
  const [codeSize, setCodeSize] = useState<CodeSize>(() =>
    readSetting<CodeSize>(CODE_SIZE_KEY, '13', ['12', '13', '14']),
  );
  const [version, setVersion] = useState<string>('1.0.0-rc.1');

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

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const activePreset = getPreset(draft.providerId);
  const previewEndpoint = normalizeEndpointUrl(draft.baseUrl, draft.protocol);
  const providerConfigured = isProviderReady(draft);

  const selectPreset = (providerId: string) => {
    const preset = getPreset(providerId);
    setTestResult(null);
    setDraft((prev) => ({
      ...prev,
      providerId: preset.id,
      protocol: preset.protocol,
      baseUrl: preset.baseUrl || prev.baseUrl,
      model: preset.defaultModel || prev.model,
    }));
  };

  const saveModel = () => {
    setModelConfig(draft);
    notify(
      isProviderReady(draft)
        ? `已保存模型配置：${activePreset.name} · ${draft.model.trim()}`
        : '已保存模型配置（未填密钥时将自动使用内置修复引擎）',
      { key: 'model-save', tone: 'ok' },
    );
  };

  const runTest = async () => {
    if (testing) return;
    setTesting(true);
    setTestResult(null);
    try {
      const result = await testAgentProvider(draft);
      setTestResult(result);
      if (result.ok) {
        setModelConfig(draft);
      }
    } finally {
      setTesting(false);
    }
  };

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

          {tab === 'model' && (
            <section className="settings-section model-settings">
              <div className="settings-section-head model-head-row">
                <span className="view-kicker">模型供应商</span>
                <span className={`model-status-pill${providerConfigured ? ' ok' : ''}`}>
                  {providerConfigured ? `${activePreset.name} · 已就绪` : '未配置外部模型（默认确定性引擎）'}
                </span>
              </div>
              <p className="settings-note">
                选择常用供应商或自定义兼容网关，即可在修复工作台启用多角色智能体对话与可视化补丁生成。
              </p>

              <div className="provider-grid" role="group" aria-label="选择模型供应商预设">
                {PROVIDER_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className={`provider-card${draft.providerId === preset.id ? ' active' : ''}`}
                    aria-pressed={draft.providerId === preset.id}
                    onClick={() => selectPreset(preset.id)}
                  >
                    <strong>{preset.name}</strong>
                    <span>{preset.region}</span>
                  </button>
                ))}
              </div>
              <p className="provider-hint">{activePreset.hint}</p>

              <div className="model-form">
                <div className="model-row-2">
                  <div className="model-field">
                    <label htmlFor="model-protocol">接口协议</label>
                    <div className="segmented" id="model-protocol" role="group" aria-label="接口协议">
                      {(['openai', 'anthropic'] as ModelProtocol[]).map((proto) => (
                        <button
                          key={proto}
                          type="button"
                          className={draft.protocol === proto ? 'active' : ''}
                          onClick={() => setDraft((prev) => ({ ...prev, protocol: proto }))}
                        >
                          {proto === 'openai' ? 'OpenAI 兼容' : 'Anthropic 原生'}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="model-field">
                    <label htmlFor="model-transport">连接模式</label>
                    <div className="segmented" id="model-transport" role="group" aria-label="连接模式">
                      {(
                        [
                          ['auto', '自动兼容'],
                          ['proxy', '同源中继'],
                          ['direct', '直连'],
                        ] as [ModelTransport, string][]
                      ).map(([mode, label]) => (
                        <button
                          key={mode}
                          type="button"
                          className={draft.transport === mode ? 'active' : ''}
                          onClick={() => setDraft((prev) => ({ ...prev, transport: mode }))}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="model-field">
                  <label htmlFor="model-base-url">接口地址（Base URL）</label>
                  <input
                    id="model-base-url"
                    className="mono"
                    type="url"
                    value={draft.baseUrl}
                    placeholder="https://api.deepseek.com/v1"
                    onChange={(event) => setDraft((prev) => ({ ...prev, baseUrl: event.target.value }))}
                  />
                  {previewEndpoint && (
                    <span className="model-endpoint-preview mono">实际请求：{previewEndpoint}</span>
                  )}
                </div>

                <div className="model-field">
                  <label htmlFor="model-name">模型名称（Model ID）</label>
                  <input
                    id="model-name"
                    className="mono"
                    type="text"
                    value={draft.model}
                    placeholder="例如 deepseek-chat / qwen-plus / ep-..."
                    onChange={(event) => setDraft((prev) => ({ ...prev, model: event.target.value }))}
                  />
                  {activePreset.models.length > 0 && (
                    <div className="model-chips">
                      {activePreset.models.map((item) => (
                        <button
                          key={item}
                          type="button"
                          className={`model-chip mono${draft.model === item ? ' active' : ''}`}
                          onClick={() => setDraft((prev) => ({ ...prev, model: item }))}
                        >
                          {item}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="model-field">
                  <label htmlFor="model-api-key">
                    API 密钥{activePreset.requiresKey ? '' : '（当前供应商可留空）'}
                  </label>
                  <div className="model-key-row">
                    <input
                      id="model-api-key"
                      className="mono"
                      type={showKey ? 'text' : 'password'}
                      autoComplete="off"
                      value={draft.apiKey}
                      placeholder={activePreset.requiresKey ? '输入供应商 API Key（不会上传至第三方日志）' : '可选填'}
                      onChange={(event) => setDraft((prev) => ({ ...prev, apiKey: event.target.value }))}
                    />
                    <button type="button" className="btn tiny" onClick={() => setShowKey((v) => !v)}>
                      {showKey ? '隐藏' : '显示'}
                    </button>
                    {draft.apiKey && (
                      <button
                        type="button"
                        className="btn tiny quiet"
                        onClick={() => {
                          clearModelProviderSecret();
                          setDraft((prev) => ({ ...prev, apiKey: '' }));
                        }}
                      >
                        清除
                      </button>
                    )}
                  </div>
                  <label className="model-remember">
                    <input
                      type="checkbox"
                      checked={draft.rememberSecret}
                      onChange={(event) =>
                        setDraft((prev) => ({ ...prev, rememberSecret: event.target.checked }))
                      }
                    />
                    <span>记住密钥以便下次直接使用（默认仅当前会话有效）</span>
                  </label>
                </div>

                <div className="model-row-2">
                  <div className="model-field">
                    <label htmlFor="model-temp">采样温度（{draft.temperature.toFixed(2)}）</label>
                    <input
                      id="model-temp"
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={draft.temperature}
                      onChange={(event) =>
                        setDraft((prev) => ({ ...prev, temperature: Number(event.target.value) }))
                      }
                    />
                  </div>
                  <div className="model-field">
                    <label htmlFor="model-tokens">最大输出 Token</label>
                    <input
                      id="model-tokens"
                      className="mono"
                      type="number"
                      min={256}
                      max={8192}
                      step={256}
                      value={draft.maxTokens}
                      onChange={(event) =>
                        setDraft((prev) => ({
                          ...prev,
                          maxTokens: Math.max(256, Math.min(8192, Number(event.target.value) || 2048)),
                        }))
                      }
                    />
                  </div>
                </div>
              </div>

              {testResult && (
                <div className={`model-test-result ${testResult.ok ? 'ok' : 'err'}`} role="status">
                  <strong>{testResult.ok ? '连通测试通过' : '连接未通过'}</strong>
                  <span>{testResult.detail}</span>
                </div>
              )}

              <div className="model-actions">
                <button
                  type="button"
                  className="btn"
                  disabled={testing || !draft.baseUrl.trim() || !draft.model.trim()}
                  onClick={() => void runTest()}
                >
                  {testing ? '正在探测…' : '测试连通性'}
                </button>
                <button
                  type="button"
                  className="btn quiet"
                  onClick={() => {
                    setTestResult(null);
                    setDraft(defaultModelConfig(draft.providerId));
                  }}
                >
                  重置当前预设
                </button>
                <button type="button" className="btn primary" onClick={saveModel}>
                  保存配置
                </button>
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
                  <b>AST 结构解析</b>
                  <span>源码在工作区实时解析，不向无关第三方上传完整仓库。</span>
                  <em>即时可用</em>
                </div>
                <div>
                  <b>规则审计与护栏</b>
                  <span>48 条确定性安全、架构与视觉规则，无需配置密钥即可运行。</span>
                  <em>即时可用</em>
                </div>
                <div>
                  <b>供应链安全核验</b>
                  <span>仅查询依赖包名与版本号以识别已知漏洞与拼写仿冒包。</span>
                  <em>按需联网</em>
                </div>
                <div>
                  <b>智能体与自定义模型</b>
                  <span>启用配置的模型供应商时，仅发送选定靶点的精简上下文与风险证据，且所有补丁应用前均经过护栏防火墙校验。</span>
                  <em>可选增强</em>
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
                  <span>代码架构透视、风险锚定、智能体可视化修复与 TRAE 契约工作台。</span>
                </div>
                <span className="settings-badge mono">v{version}</span>
              </div>
              <p className="settings-note">
                支持四层架构图、依赖结构矩阵、耦合象限、多供应商智能体可视化修复与 TRAE SOLO 修复契约。
              </p>
            </section>
          )}
        </div>

        <footer className="settings-foot">
          <span className="mono">码镜 VibeLens · v{version}</span>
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
