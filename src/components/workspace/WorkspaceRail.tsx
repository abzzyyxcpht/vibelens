import type { WorkspaceView } from '../../state/store';
import { useAppStore } from '../../state/store';

import { Fragment } from 'react';
import { Icon } from '../icons';

const LABELS: Record<WorkspaceView, string> = {
  overview: '项目总览',
  architecture: '架构探索',
  risks: '风险中心',
  repair: '修复工作台',
  timeline: '时间机器',
  launch: '发射台',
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
  const setOverlay = useAppStore((state) => state.setOverlay);
  const desktop = useAppStore((state) => state.desktop);
  const findings = useAppStore((state) => state.findings);
  const checkedCount = useAppStore((state) => state.checkedIds.length);
  const blockerCount = findings.reduce((sum, item) => sum + (item.severity === 'blocker' ? 1 : 0), 0);

  return (
    <nav className="workspace-rail" aria-label="工作区视图">
      {ITEMS.map((item) => {
        const badge =
          item.id === 'risks' && blockerCount > 0
            ? { count: blockerCount, tone: 'blocker' as const }
            : item.id === 'repair' && checkedCount > 0
              ? { count: checkedCount, tone: 'accent' as const }
              : null;
        return (
          <Fragment key={item.id}>
            <button
              className={`rail-item${view === item.id ? ' active' : ''}`}
              type="button"
              aria-current={view === item.id ? 'page' : undefined}
              aria-label={item.label}
              title={LABELS[item.id]}
              onClick={() => setView(item.id)}
            >
              <span className="rail-icon">
                <Icon name={item.id} />
              </span>
              <span className="rail-label">{item.label}</span>
              <span className="rail-full">{LABELS[item.id]}</span>
              {badge && (
                <span className={`rail-badge mono ${badge.tone}`} aria-hidden="true">
                  {badge.count}
                </span>
              )}
            </button>
            {item.id === 'risks' && (
              <button
                type="button"
                className="rail-item rail-source"
                title="源码显微镜"
                onClick={() => setOverlay('source')}
              >
                <span className="rail-icon">
                  <Icon name="file" />
                </span>
                <span className="rail-label">源码</span>
                <span className="rail-full">源码显微镜</span>
              </button>
            )}
          </Fragment>
        );
      })}
      {desktop && (
        <div className={`rail-watch${desktop.watching ? ' on' : ''}`} title={desktop.root}>
          <i aria-hidden="true" />
          <span>{desktop.watching ? '监听中' : '已暂停'}</span>
        </div>
      )}
      <button
        className="rail-item rail-settings"
        type="button"
        title="设置"
        onClick={() => setOverlay('settings')}
      >
        <span className="rail-icon">
          <Icon name="settings" />
        </span>
        <span className="rail-label">设置</span>
      </button>
    </nav>
  );
}
