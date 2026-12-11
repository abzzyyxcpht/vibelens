import type {
  ArchitectureEdge,
  ArchitectureGraph,
  ArchitectureNode,
  DependencyRef,
  LayerId,
  ParsedFile,
  SourceFile,
} from '../types';
import { LAYER_ORDER } from '../types';
import { stableId } from '../utils/hash';
import { basename, isEntryPath } from '../utils/path';
import { collectPathAliases } from './aliases';
import { findCycles } from './cycles';
import { classifyLayer } from './layers';
import { resolveSpecifier } from './resolve';

export interface GraphBuildResult {
  graph: ArchitectureGraph;
  parsedByPath: Map<string, ParsedFile>;
  pathAliases: number;
  aliasSources: string[];
}

export function buildArchitectureGraph(
  files: SourceFile[],
  parsedFiles: ParsedFile[],
  dependencies: DependencyRef[] = [],
): GraphBuildResult {
  const fileSet = new Set(files.map((file) => file.path));
  const parsedByPath = new Map(parsedFiles.map((parsed) => [parsed.path, parsed]));
  const pathAliasConfig = collectPathAliases(files);
  // Python 绝对导入可能相对仓库根或任意一级包目录；一次性计算候选根，避免逐 import 重复扫描。
  const pythonRoots = [
    ...new Set(
      files
        .filter((file) => file.language === 'python')
        .map((file) => file.path.split('/')[0])
        .filter((root) => root.length > 0 && !root.includes('.')),
    ),
  ]
    .sort()
    .slice(0, 24);
  const goModFile = files.find((file) => basename(file.path).toLowerCase() === 'go.mod');
  const goModule = goModFile
    ? /^\s*module\s+(\S+)/m.exec(goModFile.content.replace(/\/\/[^\n]*/g, ''))?.[1] ?? ''
    : '';
  const hasGoFiles = files.some((file) => file.language === 'go');
  const goDeclaredModules = dependencies
    .filter((dependency) => dependency.ecosystem === 'Go')
    .map((dependency) => dependency.name)
    .sort((a, b) => b.length - a.length || a.localeCompare(b));
  const nodes: ArchitectureNode[] = [];
  const nodeByPath = new Map<string, ArchitectureNode>();
  const layerStats: Record<LayerId, { files: number; loc: number; edges: number }> = {
    ui: { files: 0, loc: 0, edges: 0 },
    logic: { files: 0, loc: 0, edges: 0 },
    data: { files: 0, loc: 0, edges: 0 },
    external: { files: 0, loc: 0, edges: 0 },
  };

  for (const file of files) {
    const parsed = parsedByPath.get(file.path) ?? null;
    const decision = classifyLayer(file, parsed);
    const node: ArchitectureNode = {
      id: `file:${file.path}`,
      path: file.path,
      kind: 'file',
      layer: decision.layer,
      layerReason: decision.reason,
      loc: parsed?.loc ?? file.content.split('\n').length,
      fanIn: 0,
      fanOut: 0,
      hasJsx: parsed?.hasJsx ?? false,
    };
    nodes.push(node);
    nodeByPath.set(file.path, node);
    layerStats[decision.layer].files += 1;
    layerStats[decision.layer].loc += node.loc;
  }

  const packageNodes = new Map<string, ArchitectureNode>();
  const edgeMap = new Map<string, ArchitectureEdge>();
  const unresolved: ArchitectureGraph['unresolved'] = [];

  // 清单声明的依赖必须先成为外部包节点，即使源码尚未 import；供应链风险才能挂到蓝图上。
  for (const dependency of dependencies) {
    const existing = packageNodes.get(dependency.name);
    if (existing) {
      if (!existing.packageInfo) {
        existing.packageInfo = {
          name: dependency.name,
          ecosystem: dependency.ecosystem,
          requestedVersion: dependency.version,
          manifestPath: dependency.manifestPath,
          line: dependency.line,
          declared: true,
        };
      }
      continue;
    }
    const packageNode: ArchitectureNode = {
      id: `pkg:${dependency.name}`,
      path: dependency.name,
      kind: 'package',
      layer: 'external',
      layerReason: `${dependency.manifestPath} 声明的 ${dependency.ecosystem} 依赖`,
      loc: 0,
      fanIn: 0,
      fanOut: 0,
      hasJsx: false,
      packageInfo: {
        name: dependency.name,
        ecosystem: dependency.ecosystem,
        requestedVersion: dependency.version,
        manifestPath: dependency.manifestPath,
        line: dependency.line,
        declared: true,
      },
    };
    packageNodes.set(dependency.name, packageNode);
    nodes.push(packageNode);
  }

  const addEdge = (from: string, to: string, kind: ArchitectureEdge['kind'], symbols: string[], line: number): void => {
    const key = `${from}\u0000${to}\u0000${kind}`;
    const existing = edgeMap.get(key);
    if (existing) {
      for (const symbol of symbols) {
        if (!existing.symbols.includes(symbol)) existing.symbols.push(symbol);
      }
      existing.symbols.sort();
      existing.line = Math.min(existing.line, line);
      return;
    }
    edgeMap.set(key, {
      id: stableId('edge', [from, to, kind]),
      from,
      to,
      kind,
      symbols: [...new Set(symbols)].sort(),
      line,
    });
  };

  for (const file of files) {
    const parsed = parsedByPath.get(file.path);
    if (!parsed) continue;
    const fromId = `file:${file.path}`;

    for (const importRef of parsed.imports) {
      const resolution = resolveSpecifier(file.path, importRef.specifier, fileSet, {
        aliases: pathAliasConfig,
        pythonRoots: file.language === 'python' ? pythonRoots : undefined,
        goModule: hasGoFiles && file.language === 'go' ? goModule : undefined,
        goDeclaredModules: hasGoFiles && file.language === 'go' ? goDeclaredModules : undefined,
      });
      const symbols = importRef.symbols.map((symbol) => symbol.name).filter((name) => name !== 'side-effect');

      if (resolution.path) {
        if (resolution.path === file.path) continue;
        const target = nodeByPath.get(resolution.path);
        if (!target) continue;
        const kind: ArchitectureEdge['kind'] =
          target.layer === 'ui' && target.path.endsWith('.css')
            ? 'style'
            : importRef.kind === 'reexport'
              ? 'reexport'
              : file.language === 'html'
                ? 'asset'
                : 'import';
        addEdge(fromId, target.id, kind, symbols, importRef.line);
        continue;
      }

      if (resolution.packageName) {
        const packageName = resolution.packageName;
        if (!packageNodes.has(packageName)) {
          const packageNode: ArchitectureNode = {
            id: `pkg:${packageName}`,
            path: packageName,
            kind: 'package',
            layer: 'external',
            layerReason: '源码引用的外部包 / Node 内置模块',
            loc: 0,
            fanIn: 0,
            fanOut: 0,
            hasJsx: false,
          };
          packageNodes.set(packageName, packageNode);
          nodes.push(packageNode);
        }
        addEdge(fromId, `pkg:${packageName}`, 'package', symbols, importRef.line);
        continue;
      }

      if (resolution.stdlib) continue;

      unresolved.push({ from: file.path, specifier: importRef.specifier, line: importRef.line });
    }
  }

  const edges = [...edgeMap.values()];
  for (const edge of edges) {
    const from = nodes.find((node) => node.id === edge.from);
    const to = nodes.find((node) => node.id === edge.to);
    if (from) from.fanOut += 1;
    if (to) to.fanIn += 1;
  }

  for (const edge of edges) {
    if (edge.from.startsWith('pkg:')) continue;
    const fromNode = nodes.find((node) => node.id === edge.from);
    if (fromNode) layerStats[fromNode.layer].edges += 1;
  }

  const adjacency = new Map<string, string[]>();
  for (const path of fileSet) adjacency.set(path, []);
  for (const edge of edges) {
    if (!edge.from.startsWith('file:') || !edge.to.startsWith('file:')) continue;
    const from = edge.from.slice(5);
    const to = edge.to.slice(5);
    const list = adjacency.get(from);
    if (list && !list.includes(to)) list.push(to);
  }
  for (const list of adjacency.values()) list.sort();

  const cycles = findCycles([...fileSet], adjacency);
  // SCC 数量与环内文件数是两种口径：此处一次性去重，避免 UI 与冲击波重复计数。
  const cycleMembers = [...new Set(cycles.flat())].sort();

  const entryPaths = files
    .map((file) => file.path)
    .filter((path) => isEntryPath(path))
    .sort();

  nodes.sort((a, b) => {
    const layerDelta = LAYER_ORDER.indexOf(a.layer) - LAYER_ORDER.indexOf(b.layer);
    if (layerDelta !== 0) return layerDelta;
    if (a.kind !== b.kind) return a.kind === 'file' ? -1 : 1;
    return a.path.localeCompare(b.path);
  });

  edges.sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to) || a.line - b.line);
  unresolved.sort((a, b) => a.from.localeCompare(b.from) || a.line - b.line);

  return {
    graph: {
      nodes,
      edges,
      cycles,
      cycleMembers,
      cycleComponentCount: cycles.length,
      cycleFileCount: cycleMembers.length,
      layerStats,
      entryPaths,
      unresolved,
    },
    parsedByPath,
    pathAliases: pathAliasConfig.aliases.length,
    aliasSources: pathAliasConfig.sources,
  };
}

export function nodeLabel(node: ArchitectureNode): string {
  return node.kind === 'package' ? node.path : basename(node.path);
}
