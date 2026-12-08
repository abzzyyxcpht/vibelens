import { useEffect, useRef, useState } from 'react';
import { getSample, SAMPLE_PROJECTS } from './samples/manifest';
import { useAppStore } from './state/store';
import type { DrawerTab } from './state/store';
import { AccessBar } from './components/AccessBar';
import { ClickPulse } from './components/ClickPulse';
import { GraphView } from './components/GraphView';
import { GuideOverlay, GUIDE_STORAGE_KEY } from './components/GuideOverlay';
import { HealthBanner } from './components/HealthBanner';
import { HealthOverlay } from './components/HealthOverlay';
import { InspectorDrawer } from './components/InspectorDrawer';
import { PassportOverlay } from './components/PassportOverlay';
import { RulesDrawer } from './components/RulesDrawer';
import { StatusBar } from './components/StatusBar';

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
  const [dragging, setDragging] = useState(false);
  const [pane, setPane] = useState<'canvas' | 'drawer'>('canvas');
  const bootstrapped = useRef(false);
  const guideShown = useRef(false);
  const dragDepth = useRef(0);
  const hasProject = phase === 'ready' && files.length > 0;

  useEffect(() => {
    if (!hasProject) setPane('canvas');
  }, [hasProject]);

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
    <div className={`app-shell${hasProject ? '' : ' no-project'}`}>
      <AccessBar />
      <HealthBanner />
      <main
        className={`workbench ${
          hasProject ? (pane === 'drawer' ? 'show-drawer' : 'show-canvas') : 'no-inspector show-canvas'
        }`}
      >
        <section className="canvas-pane">
          <GraphView />
        </section>
        <InspectorDrawer />
      </main>
      {hasProject && (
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
