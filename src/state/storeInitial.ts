import { loadModelProviderConfig } from '../core/agent/providers';
import type { ArchitectureGraph, LayerId } from '../core/types';
import type { AppData, ThemeId } from './storeTypes';
import type { WorkspaceView } from './workspaceHistory';

const EMPTY_LAYER_STATS: Record<LayerId, { files: number; loc: number; edges: number }> = {
  ui: { files: 0, loc: 0, edges: 0 },
  logic: { files: 0, loc: 0, edges: 0 },
  data: { files: 0, loc: 0, edges: 0 },
  external: { files: 0, loc: 0, edges: 0 },
};

export const EMPTY_GRAPH: ArchitectureGraph = {
  nodes: [],
  edges: [],
  cycles: [],
  cycleMembers: [],
  cycleComponentCount: 0,
  cycleFileCount: 0,
  layerStats: EMPTY_LAYER_STATS,
  entryPaths: [],
  unresolved: [],
};

function initialTheme(): ThemeId {
  try {
    const saved = localStorage.getItem('vibelens.theme');
    if (saved === 'darkroom' || saved === 'gallery' || saved === 'system') return saved;
  } catch {
    /* 隐私模式下跟随系统 */
  }
  return 'system';
}

export function resolvedTheme(preference: ThemeId): Exclude<ThemeId, 'system'> {
  if (preference !== 'system') return preference;
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'darkroom'
    : 'gallery';
}

export function toggledTheme(preference: ThemeId): Exclude<ThemeId, 'system'> {
  return resolvedTheme(preference) === 'gallery' ? 'darkroom' : 'gallery';
}

export function applyThemePreference(preference: ThemeId): void {
  if (typeof document === 'undefined') return;
  const resolved = resolvedTheme(preference);
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved === 'darkroom' ? 'dark' : 'light';
  const meta = document.querySelector('meta[name="theme-color"]');
  meta?.setAttribute('content', resolved === 'darkroom' ? '#0c0e11' : '#f4f3ee');
}

const VIEW_IDS: WorkspaceView[] = ['overview', 'architecture', 'risks', 'repair', 'timeline', 'launch'];

export function initialView(): WorkspaceView {
  try {
    const value = localStorage.getItem('vibelens.view') as WorkspaceView | null;
    if (value && VIEW_IDS.includes(value)) return value;
  } catch {
    /* 隐私模式下回到总览 */
  }
  return 'overview';
}

export const INITIAL: AppData = {
  phase: 'idle',
  source: null,
  files: [],
  parsed: [],
  graph: EMPTY_GRAPH,
  dependencies: [],
  findings: [],
  staticFindings: [],
  supplyFindings: [],
  semanticFindings: [],
  auditStats: null,
  parseErrors: [],
  diagnostics: [],
  progress: null,
  error: null,
  sourcePathOverride: null,
  sourceLineOverride: null,
  ruleFocus: null,
  selectedPath: null,
  selectedPackageName: null,
  selectedFindingId: null,
  blast: null,
  checkedIds: [],
  tab: 'defects',
  severityFilter: 'all',
  categoryFilter: 'all',
  supplyEvidence: {},
  supplyStatus: 'idle',
  supplyStats: null,
  semanticAvailability: 'unknown',
  semanticStatus: 'idle',
  semanticModel: null,
  semanticRoles: {},
  semanticHints: [],
  semanticSkill: '',
  semanticSummary: '',
  semanticNotice: null,
  semanticStage: '',
  semanticCompression: null,
  contract: null,
  contractStale: false,
  repairSession: null,
  sandboxPatch: null,
  rulePreset: 'full',
  healthSnapshot: null,
  healthBaseline: null,
  healthDiff: null,
  healthBaselineReady: false,
  healthDismissed: false,
  overlay: 'none',
  settingsTab: 'appearance',
  modelConfig: loadModelProviderConfig(),
  simulationSeed: null,
  desktop: null,
  view: initialView(),
  theme: initialTheme(),
};
