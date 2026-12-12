import { saveModelProviderConfig } from '../../core/agent/providers';
import { computeBlastRadius, computePackageBlastRadius } from '../../core/graph/blastRadius';
import { packageFixForEvidence } from '../../core/supply/findings';
import { INITIAL, applyThemePreference } from '../storeInitial';
import { blastForFinding } from '../storeHelpers';
import type { StoreGet, StoreSet, WorkspaceActions } from '../storeTypes';

function persist(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* 隐私模式或存储不可用时只保留当前会话 */
  }
}

export function createWorkspaceActions(set: StoreSet, get: StoreGet): WorkspaceActions {
  /** 勾选变化会让已编译的契约过期。 */
  const setCheckedIds = (checkedIds: string[]) => set({ checkedIds, contractStale: get().contract !== null });

  return {
    openSource(path, line) {
      if (!get().files.some((file) => file.path === path)) return;
      set({
        overlay: 'source',
        sourcePathOverride: path,
        sourceLineOverride: line && Number.isInteger(line) && line > 0 ? line : null,
        ruleFocus: null,
      });
    },

    openRule(id) {
      set({ overlay: 'rules', ruleFocus: id, sourcePathOverride: null, sourceLineOverride: null, simulationSeed: null });
    },

    openSimulation(seed) {
      if (seed) {
        const state = get();
        if (state.graph.nodes.some((node) => node.kind === 'file' && node.path === seed.path)) {
          get().focusNode(seed.path);
        }
      }
      set({
        overlay: 'simulate',
        simulationSeed: seed ?? null,
        sourcePathOverride: null,
        sourceLineOverride: null,
        ruleFocus: null,
      });
    },

    setOverlay(overlay) {
      set({
        overlay,
        sourcePathOverride: null,
        sourceLineOverride: null,
        ruleFocus: null,
        simulationSeed: overlay === 'simulate' ? get().simulationSeed : null,
      });
    },

    openSettings(tab = 'appearance') {
      set({
        overlay: 'settings',
        settingsTab: tab,
        sourcePathOverride: null,
        sourceLineOverride: null,
        ruleFocus: null,
      });
    },

    setModelConfig(config) {
      saveModelProviderConfig(config);
      set({ modelConfig: config });
    },

    setView(view) {
      set({ view });
      persist('vibelens.view', view);
    },

    setTheme(theme) {
      persist('vibelens.theme', theme);
      applyThemePreference(theme);
      set({ theme });
    },

    reset() {
      // 返回首页不改变外观与模型供应商配置，理由同 ingestRaw。
      set({ ...INITIAL, theme: get().theme, modelConfig: get().modelConfig });
    },

    focusFinding(id, options = {}) {
      const state = get();
      const finding = state.findings.find((item) => item.id === id);
      if (!finding) return;
      set({
        selectedFindingId: finding.id,
        selectedPath: finding.file,
        selectedPackageName: finding.scope.packageName ?? null,
        blast: blastForFinding(state.graph, state.files, finding),
        tab: options.keepTab ? state.tab : 'blast',
      });
    },

    focusNode(path) {
      const state = get();
      if (!state.graph.nodes.some((node) => node.kind === 'file' && node.path === path)) return;
      const finding = state.findings.find((item) => item.file === path) ?? null;
      set({
        selectedPath: path,
        selectedPackageName: null,
        selectedFindingId: finding?.id ?? null,
        blast: computeBlastRadius(state.graph, state.files, path, finding),
        tab: 'blast',
      });
    },

    focusPackage(name) {
      const state = get();
      const packageNode = state.graph.nodes.find((node) => node.kind === 'package' && node.path === name);
      if (!packageNode) return;
      const evidence = Object.values(state.supplyEvidence).find(
        (item) => item.packageName === name && item.ecosystem === packageNode.packageInfo?.ecosystem,
      );
      const finding =
        state.findings.find((item) => item.scope.kind === 'package' && item.scope.packageName === name) ?? null;
      const mode = finding?.scope.packageFix ?? packageFixForEvidence(evidence);
      set({
        selectedPath: null,
        selectedPackageName: name,
        selectedFindingId: finding?.id ?? null,
        blast: computePackageBlastRadius(state.graph, state.files, name, mode, finding),
        tab: 'blast',
      });
    },

    setTab(tab) {
      set({ tab });
    },

    clearSelection() {
      const state = get();
      if (!state.selectedPath && !state.selectedPackageName && !state.selectedFindingId && !state.blast) return;
      set({ selectedPath: null, selectedPackageName: null, selectedFindingId: null, blast: null });
    },

    setSeverityFilter(value) {
      set({ severityFilter: value });
    },

    setCategoryFilter(value) {
      set({ categoryFilter: value });
    },

    toggleChecked(id) {
      const current = get().checkedIds;
      setCheckedIds(current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
    },

    setChecked(ids, checked) {
      const current = new Set(get().checkedIds);
      for (const id of ids) {
        if (checked) current.add(id);
        else current.delete(id);
      }
      setCheckedIds([...current].sort());
    },

    clearChecked() {
      setCheckedIds([]);
    },

    dismissError() {
      set({ error: null });
    },

    dismissDiagnostics() {
      set({ diagnostics: [] });
    },
  };
}
