import { useEffect, useRef, useState } from 'react';
import type {
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';
import { getSample, SAMPLE_PROJECTS } from './samples/manifest';
import { useAppStore } from './state/store';
import type { DrawerTab } from './state/store';
import { AccessBar } from './components/AccessBar';
import { ClickPulse } from './components/ClickPulse';
import { CommandPalette } from './components/CommandPalette';
import { GraphView } from './components/GraphView';
import { GuideOverlay, GUIDE_STORAGE_KEY } from './components/GuideOverlay';
import { HealthBanner } from './components/HealthBanner';
import { HealthOverlay } from './components/HealthOverlay';
import { InspectorDrawer } from './components/InspectorDrawer';
import { PassportOverlay } from './components/PassportOverlay';
import { RulesDrawer } from './components/RulesDrawer';
import { SettingsOverlay } from './components/SettingsOverlay';
import { SourceLensOverlay } from './components/SourceLensOverlay';
import { StatusBar } from './components/StatusBar';
import { LaunchView } from './components/workspace/LaunchView';
import { OverviewView } from './components/workspace/OverviewView';
import { RepairStudio } from './components/workspace/RepairStudio';
import { RiskCenter } from './components/workspace/RiskCenter';
import { TimelineView } from './components/workspace/TimelineView';
import { WorkspaceRail } from './components/workspace/WorkspaceRail';

function parseTab(value: string | null): DrawerTab | undefined {
  return value === 'defects' || value === 'blast' || value === 'contract' ? value : undefined;
}

function hasFiles(dataTransfer: DataTransfer | null): boolean {
  return Boolean(dataTransfer && Array.from(dataTransfer.types).includes('Files'));
}

function isTypingTarget(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  if (!element) return false;
  return (
    element.tagName === 'INPUT' ||
    element.tagName === 'TEXTAREA' ||
    element.tagName === 'SELECT' ||
    element.isContentEditable
  );
}

export default function App() {
  const loadSample = useAppStore((state) => state.loadSample);
  const ingestDrop = useAppStore((state) => state.ingestDrop);
  const phase = useAppStore((state) => state.phase);
  const files = useAppStore((state) => state.files);
  const overlay = useAppStore((state) => state.overlay);
  const setOverlay = useAppStore((state) => state.setOverlay);
  const findings = useAppStore((state) => state.findings);
  const view = useAppStore((state) => state.view);
  const applyDesktopChanges = useAppStore((state) => state.applyDesktopChanges);
  const ingestDesktopProject = useAppStore((state) => state.ingestDesktopProject);
  const [dragging, setDragging] = useState(false);
  const [pane, setPane] = useState<'canvas' | 'drawer'>('canvas');
  const [drawerWidth, setDrawerWidth] = useState(() => {
    try {
      const saved = Number(localStorage.getItem('vibelens.drawerWidth'));
      if (Number.isFinite(saved) && saved >= 340 && saved <= 640) return saved;
    } catch {
      /* 本地存储不可用时使用默认宽度 */
    }
    return 400;
  });
  const bootstrapped = useRef(false);
  const guideShown = useRef(false);
  const dragDepth = useRef(0);
  const hasProject = phase === 'ready' && files.length > 0;

  useEffect(() => {
    if (!hasProject) setPane('canvas');
  }, [hasProject]);

  const resizeDrawer = (width: number): void => {
    const next = Math.round(Math.min(640, Math.max(340, width)));
    setDrawerWidth(next);
    try {
      localStorage.setItem('vibelens.drawerWidth', String(next));
    } catch {
      /* 本地存储不可用时仅保留内存状态 */
    }
  };

  const onSplitterDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = drawerWidth;
    document.body.classList.add('resizing');
    const move = (moveEvent: PointerEvent) => resizeDrawer(startWidth - (moveEvent.clientX - startX));
    const up = () => {
      document.body.classList.remove('resizing');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const onSplitterKey = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      resizeDrawer(drawerWidth + 24);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      resizeDrawer(drawerWidth - 24);
    } else if (event.key === 'Home') {
      event.preventDefault();
      resizeDrawer(400);
    }
  };

  useEffect(() => {
    const bridge = typeof window !== 'undefined' ? window.vibelens : undefined;
    if (!bridge) return;
    let cancelled = false;
    void bridge
      .startupProject()
      .then((project) => {
        if (!cancelled && project) void ingestDesktopProject(project);
      })
      .catch(() => {
        /* 启动项目读取失败时保留落地页，由用户手动绑定 */
      });
    return () => {
      cancelled = true;
    };
  }, [ingestDesktopProject]);

  useEffect(() => {
    const bridge = typeof window !== 'undefined' ? window.vibelens : undefined;
    if (!bridge) return;
    const offChanged = bridge.onChanged((paths) => {
      void applyDesktopChanges(paths);
    });
    const offError = bridge.onWatchError((message) => {
      useAppStore.setState({ error: `文件监听异常：${message}` });
    });
    return () => {
      offChanged();
      offError();
    };
  }, [applyDesktopChanges]);

  useEffect(() => {
    if (bootstrapped.current) return;
    bootstrapped.current = true;
    const params = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    // GitHub 只做表单预填，不在页面加载时自动发起网络请求；用户点击「读取」才拉取。
    const sample = params.get('sample') ?? hashParams.get('sample');
    if (!sample || !getSample(sample)) return;
    void loadSample(sample, {
      selectPath: params.get('file') ?? undefined,
      tab: parseTab(params.get('tab')),
    });
  }, [loadSample]);

  useEffect(() => {
    const onDragEnter = (event: DragEvent) => {
      if (!hasFiles(event.dataTransfer)) return;
      event.preventDefault();
      dragDepth.current += 1;
      setDragging(true);
    };
    const onDragOver = (event: DragEvent) => {
      if (!hasFiles(event.dataTransfer)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    };
    const onDragLeave = () => {
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDragging(false);
    };
    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event.dataTransfer)) return;
      event.preventDefault();
      dragDepth.current = 0;
      setDragging(false);
      if (event.dataTransfer) void ingestDrop(event.dataTransfer);
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [ingestDrop]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;
      if (event.key === 'Escape') {
        setOverlay('none');
        return;
      }
      if (event.key === '1' || event.key === '2' || event.key === '3') {
        const sample = SAMPLE_PROJECTS[Number(event.key) - 1];
        if (sample) void loadSample(sample.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [loadSample, setOverlay]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        const current = useAppStore.getState().overlay;
        setOverlay(current === 'palette' ? 'none' : 'palette');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setOverlay]);

  useEffect(() => {
    if (phase !== 'ready' || guideShown.current) return;
    guideShown.current = true;
    let seen = false;
    try {
      seen = localStorage.getItem(GUIDE_STORAGE_KEY) === 'done';
    } catch {
      seen = false;
    }
    if (!seen) setOverlay('guide');
  }, [phase, setOverlay]);

  return (
    <div
      className={`app-shell${hasProject ? '' : ' no-project'}${
        hasProject && view !== 'architecture' ? ' no-switcher' : ''
      }`}
    >
      <AccessBar />
      <HealthBanner />
      {hasProject ? (
        <main className="workspace-view">
          <WorkspaceRail />
          <div className="workspace-main">
            {view === 'overview' && <OverviewView />}
            {view === 'architecture' && (
              <div
                className={`workbench ${pane === 'drawer' ? 'show-drawer' : 'show-canvas'}`}
                style={{ '--drawer-w': `${drawerWidth}px` } as CSSProperties}
              >
                <section className="canvas-pane">
                  <GraphView />
                </section>
                <div
                  className="pane-splitter"
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="调整缺陷面板宽度"
                  aria-valuemin={340}
                  aria-valuemax={640}
                  aria-valuenow={drawerWidth}
                  tabIndex={0}
                  title="拖动调整宽度 · 双击复位"
                  onPointerDown={onSplitterDown}
                  onKeyDown={onSplitterKey}
                  onDoubleClick={() => resizeDrawer(400)}
                >
                  <i />
                </div>
                <InspectorDrawer />
              </div>
            )}
            {view === 'risks' && <RiskCenter />}
            {view === 'repair' && <RepairStudio />}
            {view === 'timeline' && <TimelineView />}
            {view === 'launch' && <LaunchView />}
          </div>
        </main>
      ) : (
        <main className="workbench no-inspector show-canvas">
          <section className="canvas-pane">
            <GraphView />
          </section>
          <InspectorDrawer />
        </main>
      )}
      {hasProject && view === 'architecture' && (
        <nav className="mobile-switcher" aria-label="移动端面板切换">
          <button
            className={pane === 'canvas' ? 'active' : ''}
            type="button"
            onClick={() => setPane('canvas')}
          >
            架构画布
          </button>
          <button
            className={pane === 'drawer' ? 'active' : ''}
            type="button"
            onClick={() => setPane('drawer')}
          >
            缺陷与契约
            <span className="mono">{findings.length}</span>
          </button>
        </nav>
      )}
      <StatusBar />
      {overlay === 'rules' && <RulesDrawer />}
      {overlay === 'passport' && <PassportOverlay />}
      {overlay === 'health' && <HealthOverlay />}
      {overlay === 'guide' && <GuideOverlay />}
      {overlay === 'palette' && <CommandPalette onClose={() => setOverlay('none')} />}
      {overlay === 'source' && <SourceLensOverlay />}
      {overlay === 'settings' && <SettingsOverlay />}
      {dragging && (
        <div className="drop-overlay">
          <div className="msg">
            释放以解析 · 源码不离本地
            <span className="sub">文件夹 / ZIP / 源码文件 · 端侧 Worker 处理</span>
          </div>
        </div>
      )}
      <ClickPulse />
    </div>
  );
}
