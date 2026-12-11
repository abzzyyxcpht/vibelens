import { create } from 'zustand';
import { createAnalysisActions } from './slices/analysis';
import { createDesktopActions } from './slices/desktop';
import { createIngestActions } from './slices/ingest';
import { createRepairActions } from './slices/repair';
import { createWorkspaceActions } from './slices/workspace';
import { INITIAL } from './storeInitial';
import type { AppState } from './storeTypes';
import { rememberWorkspace } from './workspaceHistory';

/**
 * 全局 store：只做编排。
 * 数据形状见 storeTypes.ts；各类动作按职责拆分在 slices/ 下：
 * - ingest     接入与全量分析
 * - desktop    桌面伴生、监听与增量重解析
 * - analysis   供应链、语义深诊、健康快照、规则集
 * - workspace  导航、选择、筛选、浮层与外观
 * - repair     契约编译与修复会话
 */
export const useAppStore = create<AppState>()((set, get) => ({
  ...INITIAL,
  ...createIngestActions(set, get),
  ...createDesktopActions(set, get),
  ...createAnalysisActions(set, get),
  ...createWorkspaceActions(set, get),
  ...createRepairActions(set, get),
}));

export type {
  AppState,
  ContractView,
  DesktopState,
  DrawerTab,
  IngestProgress,
  OverlayId,
  Phase,
  SandboxPatchState,
  SemanticAvailability,
  SemanticStatus,
  SimulationSeed,
  SupplyStatus,
  ThemeId,
  WorkspaceView,
} from './storeTypes';
export { applyThemePreference, resolvedTheme, toggledTheme } from './storeInitial';

// 只在分析成功或导航真正变化后持久化导航元数据。
useAppStore.subscribe((state, previous) => {
  if (state.phase !== 'ready' || !state.source?.projectId) return;
  if (
    previous.phase === 'ready' &&
    previous.source === state.source &&
    previous.view === state.view &&
    previous.selectedPath === state.selectedPath &&
    previous.selectedFindingId === state.selectedFindingId &&
    previous.severityFilter === state.severityFilter &&
    previous.categoryFilter === state.categoryFilter
  ) {
    return;
  }
  const { projectId, label, kind, sampleId, repo } = state.source;
  rememberWorkspace({
    projectId,
    label,
    kind,
    sampleId,
    repo,
    view: state.view,
    path: state.selectedPath,
    finding: state.selectedFindingId,
    severity: state.severityFilter,
    category: state.categoryFilter,
  });
});
