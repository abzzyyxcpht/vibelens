import type { ReactNode } from 'react';
import type { WorkspaceView } from '../../state/store';
import { useAppStore } from '../../state/store';

const ICONS: Record<WorkspaceView, ReactNode> = {
  overview: (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <rect x="3" y="3" width="6" height="6" rx="1" />
      <rect x="11" y="3" width="6" height="6" rx="1" />
      <rect x="3" y="11" width="6" height="6" rx="1" />
      <rect x="11" y="11" width="6" height="6" rx="1" />
    </svg>
  ),
  architecture: (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="5" cy="5" r="2" />
      <circle cx="15" cy="6" r="2" />
      <circle cx="7" cy="15" r="2" />
      <path d="M6.8 6.2l6.4-.4M6 7l.7 6M14 7.8l-5 5.4" />
    </svg>
  ),
  risks: (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path d="M10 3l7 14H3z" />
      <path d="M10 8v4M10 14h.01" />
    </svg>
  ),
  repair: (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path d="M4 16l6-6" />
      <path d="M12 4l4 4-3 3-4-4z" />
    </svg>
  ),
  timeline: (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="10" cy="10" r="7" />
      <path d="M10 6v4l3 2" />
    </svg>
  ),
  launch: (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path d="M10 3c3 2 5 5 5 9l-5 4-5-4c0-4 2-7 5-9z" />
      <circle cx="10" cy="9" r="1.5" />
    </svg>
  ),
};

const ITEMS: { id: WorkspaceView; label: string }[] = [
  { id: 'overview', label: '总览' },
  { id: 'architecture', label: '架构' },
  { id: 'risks', label: '风险' },
  { id: 'repair', label: '修复' },
  { id: 'timeline', label: '时间' },
  { id: 'launch', label: '发射' },
];

export function WorkspaceRail() {
  const view = useAppStore((state) => state.view);
  const setView = useAppStore((state) => state.setView);
  const desktop = useAppStore((state) => state.desktop);

  return (
    <nav className="workspace-rail" aria-label="工作区视图">
      {ITEMS.map((item, index) => (
        <button
          key={item.id}
          className={`rail-item${view === item.id ? ' active' : ''}`}
          type="button"
          aria-current={view === item.id ? 'page' : undefined}
          title={item.label}
          onClick={() => setView(item.id)}
        >
          <span className="rail-icon">{ICONS[item.id]}</span>
          <span className="rail-label">{item.label}</span>
          <span className="rail-index">{String(index + 1).padStart(2, '0')}</span>
        </button>
      ))}
      {desktop && (
        <div className={`rail-watch${desktop.watching ? ' on' : ''}`} title={desktop.root}>
          <i aria-hidden="true" />
          <span>{desktop.watching ? 'LIVE' : 'PAUSED'}</span>
        </div>
      )}
    </nav>
  );
}
