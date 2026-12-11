import { projectIdForSource } from '../../core/health/key';
import { readRepairSession } from '../../core/health/repairStore';
import { computeBlastRadius } from '../../core/graph/blastRadius';
import { buildArchitectureGraph } from '../../core/graph/buildGraph';
import { readDataTransfer, readFileList } from '../../core/ingest/folder';
import { normalizeFileSet } from '../../core/ingest/fileFilter';
import { ingestGithub, parseGithubTarget } from '../../core/ingest/github';
import { readZipFile } from '../../core/ingest/zip';
import { parseFilesInWorker } from '../../core/parsers/workerClient';
import { collectDependencies } from '../../core/supply/manifests';
import type { RulePresetId, SourceDescriptor } from '../../core/types';
import { loadSampleRawFiles } from '../../samples';
import { getSample } from '../../samples/manifest';
import { notify } from '../toast';
import { recentWorkspaces } from '../workspaceHistory';
import { INITIAL, initialView } from '../storeInitial';
import { contractFromRepair, errorMessage, isSameSource, runPresetAudit } from '../storeHelpers';
import type { IngestActions, StoreGet, StoreSet } from '../storeTypes';

export function createIngestActions(set: StoreSet, get: StoreGet): IngestActions {
  return {
    async ingestRaw(descriptor, rawFiles, stripRoot, options = {}) {
      const previous = get();
      const retainedRepair =
        previous.repairSession && isSameSource(previous.source, descriptor) ? previous.repairSession : null;
      set({
        ...INITIAL,
        // 外观偏好不属于项目状态：保留本次会话里切换过的主题，否则会与已写入 localStorage 的值不一致。
        theme: previous.theme,
        phase: 'ingesting',
        source: descriptor,
        repairSession: retainedRepair,
        contract: retainedRepair ? contractFromRepair(retainedRepair) : null,
        progress: { label: '归一化源码', done: 0, total: rawFiles.length },
        diagnostics: [],
        tab: options.tab ?? 'defects',
      });

      try {
        const normalized = normalizeFileSet(rawFiles, { stripRoot });
        if (normalized.files.length === 0) {
          throw new Error('没有可分析的源码文件（已排除依赖目录、锁文件、二进制与超限文件）');
        }
        const projectId = retainedRepair?.projectId ?? projectIdForSource(descriptor, normalized.files);
        const dependencies = collectDependencies(normalized.files);

        set({
          phase: 'parsing',
          files: normalized.files,
          dependencies,
          progress: { label: 'Worker 解析 AST', done: 0, total: normalized.files.length },
        });

        const [project, activeRepair] = await Promise.all([
          parseFilesInWorker(normalized.files, (done, total) => {
            if (get().files === normalized.files) set({ progress: { label: 'Worker 解析 AST', done, total } });
          }),
          retainedRepair ?? readRepairSession(projectId),
        ]);
        if (get().files !== normalized.files) return;
        const historyAliases = [
          ...new Set([projectIdForSource(descriptor, normalized.files), ...(activeRepair?.historyAliases ?? [])]),
        ].filter((key) => key !== projectId);
        const identifiedDescriptor: SourceDescriptor = { ...descriptor, projectId, historyAliases };
        const savedPreset = retainedRepair ? previous.rulePreset : activeRepair?.baseline.preset;
        const rulePreset: RulePresetId =
          savedPreset === 'security' || savedPreset === 'deploy-ready' ? savedPreset : 'full';

        const { graph, pathAliases, aliasSources } = buildArchitectureGraph(normalized.files, project.files, dependencies);
        set({ progress: { label: '规则扫描与建图', done: 0, total: 1 } });
        const audit = runPresetAudit(normalized.files, project.files, rulePreset);

        const diagnostics = [...normalized.diagnostics, ...(options.notes ?? []), ...audit.errors];
        if (pathAliases > 0) {
          diagnostics.push(`已应用 ${pathAliases} 条路径别名（${aliasSources.join(' / ')}）`);
        }
        if (graph.unresolved.length > 0) diagnostics.push(`${graph.unresolved.length} 个相对导入未能解析为项目文件`);
        if (project.errors.length > 0) diagnostics.push(`${project.errors.length} 个文件存在 AST 解析告警`);

        const bookmark = recentWorkspaces().find((item) => item.projectId === projectId);
        const candidatePath = options.selectPath ?? bookmark?.path;
        const selectedPath = normalized.files.find((file) => file.path === candidatePath)?.path ?? null;
        const rememberedFinding =
          !options.selectPath && bookmark?.finding
            ? audit.findings.find((item) => item.id === bookmark.finding && item.file === selectedPath)
            : undefined;
        const selectedFinding = selectedPath
          ? rememberedFinding ??
            (options.selectPath ? audit.findings.find((finding) => finding.file === selectedPath) : null) ??
            null
          : null;
        const blast = selectedPath ? computeBlastRadius(graph, normalized.files, selectedPath, selectedFinding) : null;

        set({
          phase: 'ready',
          source: { ...identifiedDescriptor, detail: `${normalized.files.length} 文件 · ${dependencies.length} 依赖 · 端侧解析` },
          rulePreset,
          files: normalized.files,
          repairSession: activeRepair,
          contract: activeRepair ? contractFromRepair(activeRepair) : null,
          parsed: project.files,
          graph,
          dependencies,
          findings: audit.findings,
          staticFindings: audit.findings,
          supplyFindings: [],
          semanticFindings: [],
          auditStats: audit.stats,
          parseErrors: project.errors,
          diagnostics,
          progress: null,
          error: null,
          selectedPath,
          selectedPackageName: null,
          selectedFindingId: selectedFinding?.id ?? null,
          blast,
          tab: options.tab ?? 'defects',
          view: options.selectPath || options.tab ? 'architecture' : bookmark?.view ?? initialView(),
          severityFilter: bookmark?.severity ?? 'all',
          categoryFilter: bookmark?.category ?? 'all',
        });

        // 耗时操作要有结果反馈：分析完成时报告真实数量，阻断用警示语气。
        const blockerCount = audit.findings.filter((finding) => finding.severity === 'blocker').length;
        notify(
          `分析完成 · ${normalized.files.length} 个文件 · ${audit.findings.length} 条发现${
            graph.cycleComponentCount > 0 ? ` · ${graph.cycleComponentCount} 组循环` : ''
          }`,
          { tone: blockerCount > 0 ? 'warn' : 'ok', key: 'ingest' },
        );
        void get().scanSupply();
        void get().checkSemanticAvailability();
      } catch (error) {
        set({
          phase: get().files.length > 0 ? 'ready' : 'error',
          progress: null,
          error: errorMessage(error),
        });
      }
    },

    async loadSample(id, options = {}) {
      const descriptor = getSample(id);
      if (!descriptor) {
        set({ error: `未知样本：${id}` });
        return;
      }
      set({ phase: 'ingesting', progress: { label: '载入内置样本', done: 0, total: 1 } });
      try {
        const rawFiles = await loadSampleRawFiles(id);
        await get().ingestRaw(
          { kind: 'sample', label: descriptor.title, detail: descriptor.stack, sampleId: id },
          rawFiles,
          false,
          options,
        );
      } catch (error) {
        set({ phase: 'error', progress: null, error: errorMessage(error) });
      }
    },

    async ingestFolder(fileList) {
      try {
        const rawFiles = await readFileList(fileList);
        const root = rawFiles[0]?.path.split('/')[0] ?? '本地文件夹';
        await get().ingestRaw({ kind: 'folder', label: `文件夹 · ${root}`, detail: '源码不离本地' }, rawFiles, true);
      } catch (error) {
        set({ error: errorMessage(error) });
      }
    },

    async ingestZip(file) {
      set({ phase: 'ingesting', progress: { label: '解包 ZIP', done: 0, total: 1 } });
      try {
        const rawFiles = await readZipFile(file);
        await get().ingestRaw({ kind: 'zip', label: `ZIP · ${file.name}`, detail: '源码不离本地' }, rawFiles, true);
      } catch (error) {
        set({ phase: 'error', progress: null, error: errorMessage(error) });
      }
    },

    async ingestGithubRepo(input) {
      const target = parseGithubTarget(input);
      if (!target) {
        set({ error: '无法识别 GitHub 仓库地址，请输入 owner/repo 或完整仓库 URL' });
        return;
      }
      set({
        phase: 'ingesting',
        progress: { label: '读取 GitHub 文件树', done: 0, total: 1 },
        error: null,
      });
      try {
        const result = await ingestGithub(target, (progress) => {
          set({ progress: { label: progress.message, done: progress.done, total: progress.total } });
        });
        await get().ingestRaw(
          {
            kind: 'github',
            label: result.label,
            detail: '公开仓库 · 只读',
            repo: `${target.owner}/${target.repo}`,
            projectId: `github:${target.owner}/${target.repo}@${result.ref}`,
          },
          result.files,
          false,
          { notes: result.notes },
        );
      } catch (error) {
        set({
          phase: get().files.length > 0 ? 'ready' : 'error',
          progress: null,
          error: errorMessage(error),
        });
      }
    },

    async ingestDrop(dataTransfer) {
      try {
        const payload = await readDataTransfer(dataTransfer);
        if (!payload) {
          set({ error: '未识别拖拽内容，请拖入文件夹、ZIP 或源码文件' });
          return;
        }
        if (payload.kind === 'zip' && payload.file) {
          await get().ingestZip(payload.file);
          return;
        }
        await get().ingestRaw(
          { kind: 'folder', label: `拖拽 · ${payload.label}`, detail: '源码不离本地' },
          payload.files,
          true,
        );
      } catch (error) {
        set({ error: errorMessage(error) });
      }
    },
  };
}
