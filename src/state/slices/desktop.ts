import { getDesktop } from '../../core/desktop/client';
import { computeBlastRadius } from '../../core/graph/blastRadius';
import { buildArchitectureGraph } from '../../core/graph/buildGraph';
import { normalizeFileSet } from '../../core/ingest/fileFilter';
import { parseFilesInWorker } from '../../core/parsers/workerClient';
import { collectDependencies } from '../../core/supply/manifests';
import type { SourceDescriptor } from '../../core/types';
import { errorMessage, mergeFindings, runPresetAudit } from '../storeHelpers';
import type { DesktopActions, DesktopState, StoreGet, StoreSet } from '../storeTypes';

const DESKTOP_DETAIL = '桌面伴生 · 实时监听';

function desktopDescriptor(project: VibelensProject): SourceDescriptor {
  return {
    kind: 'folder',
    label: `本地项目 · ${project.name}`,
    detail: DESKTOP_DETAIL,
    projectId: `desktop:${project.root.replace(/\\/g, '/')}`,
  };
}

export function createDesktopActions(set: StoreSet, get: StoreGet): DesktopActions {
  /** ingestRaw 会把 detail 改写为统计信息；桌面项目统一显示监听状态。 */
  const markDesktopSource = () => {
    const source = get().source;
    return source ? { ...source, detail: DESKTOP_DETAIL } : source;
  };

  return {
    async ingestDesktopProject(project) {
      const success = await get().ingestRaw(desktopDescriptor(project), project.files, false, {
        notes: [
          `桌面项目：${project.root}`,
          ...(project.truncated ? ['已达到 400 文件上限，仅分析前 400 个文件'] : []),
        ],
      });
      if (get().files.length === 0) return;
      if (!success) return;
      set({
        source: markDesktopSource(),
        desktop: {
          root: project.root,
          name: project.name,
          watching: true,
          lastEventAt: null,
          lastChanges: [],
          error: null,
        },
      });
    },

    async bindDesktopProject() {
      const bridge = getDesktop();
      if (!bridge) {
        set({ error: '绑定本地项目需要桌面版：请运行 npm run desktop 或安装 Windows 应用' });
        return;
      }
      try {
        const project = await bridge.pickProject();
        if (!project) return;
        await get().ingestDesktopProject(project);
      } catch (error) {
        set({ error: errorMessage(error) });
      }
    },

    async refreshDesktopProject() {
      const bridge = getDesktop();
      const state = get();
      if (!bridge) {
        set({ error: '桌面伴生能力不可用' });
        return;
      }
      if (!state.desktop) {
        set({ error: '请先绑定本地项目' });
        return;
      }
      try {
        const project = await bridge.readProject();
        if (!project) return;
        const desktop = {
          ...state.desktop,
          lastEventAt: new Date().toISOString(),
          lastChanges: [],
          error: null,
        };
        const success = await get().ingestRaw(desktopDescriptor(project), project.files, false, {
          notes: [`完整复检：读取 ${project.files.length} 个文件${project.truncated ? '（达到上限）' : ''}`],
        });
        if (success) set({ desktop, source: markDesktopSource() });
      } catch (error) {
        set({ error: errorMessage(error) });
      }
    },

    async setWatching(enabled) {
      const bridge = getDesktop();
      const state = get();
      if (!bridge || !state.desktop) return;
      try {
        const result = await bridge.setWatching(enabled);
        set({ desktop: { ...state.desktop, watching: result.watching } });
      } catch (error) {
        set({ desktop: { ...state.desktop, error: errorMessage(error) } });
      }
    },

    async applyDesktopChanges(paths) {
      const bridge = getDesktop();
      const state = get();
      const current = state.desktop;
      if (!bridge || !current || paths.length === 0) return;
      const touched = (extra: Partial<DesktopState> = {}): DesktopState => ({
        ...current,
        lastEventAt: new Date().toISOString(),
        lastChanges: [...paths],
        ...extra,
      });
      try {
        const delta = await bridge.readChanges(paths);
        if (delta.full) {
          await get().refreshDesktopProject();
          return;
        }
        const changed = normalizeFileSet(delta.files, { stripRoot: false }).files;
        const removed = new Set(delta.removed);
        if (changed.length === 0 && removed.size === 0) {
          set({ desktop: touched() });
          return;
        }
        const changedPaths = new Set(changed.map((file) => file.path));
        const untouched = (path: string) => !removed.has(path) && !changedPaths.has(path);
        const nextFiles = [...state.files.filter((file) => untouched(file.path)), ...changed].sort((a, b) =>
          a.path.localeCompare(b.path),
        );
        if (nextFiles.length === 0) {
          set({
            desktop: touched(),
            diagnostics: [...state.diagnostics, '监听：项目文件已全部移除'],
          });
          return;
        }
        // 增量重解析：只把变更文件送进 Worker，其余沿用上一轮 AST。
        const parsedChanged =
          changed.length > 0 ? await parseFilesInWorker(changed) : { files: [], errors: [], parseMs: 0 };
        const parsedMap = new Map(
          state.parsed.filter((file) => untouched(file.path)).map((file) => [file.path, file] as const),
        );
        for (const file of parsedChanged.files) parsedMap.set(file.path, file);
        const nextParsed = [...parsedMap.values()].sort((a, b) => a.path.localeCompare(b.path));
        const dependencies = collectDependencies(nextFiles);
        const { graph } = buildArchitectureGraph(nextFiles, nextParsed, dependencies);
        const audit = runPresetAudit(nextFiles, nextParsed, state.rulePreset);
        const findings = mergeFindings(audit.findings, state.supplyFindings, state.semanticFindings);
        const selectedFinding = findings.find((finding) => finding.id === state.selectedFindingId) ?? null;
        const selectedPath =
          state.selectedPath && nextFiles.some((file) => file.path === state.selectedPath) ? state.selectedPath : null;
        const blast = selectedPath ? computeBlastRadius(graph, nextFiles, selectedPath, selectedFinding) : null;
        const changeSummary = `${changed.length} 个文件更新${removed.size > 0 ? ` · ${removed.size} 个移除` : ''}`;
        set({
          files: nextFiles,
          parsed: nextParsed,
          parseErrors: nextParsed.filter(file => file.parseError).map(file => `${file.path}: ${file.parseError}`),
          healthSnapshot: null,
          graph,
          dependencies,
          findings,
          staticFindings: audit.findings,
          auditStats: audit.stats,
          selectedPath,
          selectedFindingId: selectedFinding?.id ?? null,
          blast,
          contractStale: state.contract !== null,
          diagnostics: [...state.diagnostics.filter((item) => !item.startsWith('监听：')), `监听：${changeSummary}`],
          desktop: touched({
            lastChanges: [...new Set([...changedPaths, ...removed])].sort(),
            error: null,
          }),
        });
        void get().scanSupply();
        void get().captureHealth({ compare: true });
      } catch (error) {
        set({
          desktop: { ...current, error: errorMessage(error) },
          error: `监听增量分析失败：${errorMessage(error)}`,
        });
      }
    },
  };
}
