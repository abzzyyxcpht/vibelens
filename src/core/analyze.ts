import type { ArchitectureGraph, AuditResult, DependencyRef, ParsedFile, SourceFile } from './types';
import { runAudit } from './audit/engine';
import { buildArchitectureGraph } from './graph/buildGraph';
import { parseProjectSync } from './parsers/parseProject';
import { collectDependencies } from './supply/manifests';

export interface SyncAnalysis {
  files: SourceFile[];
  parsedFiles: ParsedFile[];
  graph: ArchitectureGraph;
  dependencies: DependencyRef[];
  audit: AuditResult;
  parseErrors: string[];
  parseMs: number;
}

/** 同步分析管线：Node 数值审计脚本使用；浏览器主线程使用 Worker 版本。 */
export function analyzeSync(files: SourceFile[]): SyncAnalysis {
  const project = parseProjectSync(files);
  const dependencies = collectDependencies(files);
  const { graph } = buildArchitectureGraph(files, project.files, dependencies);
  const audit = runAudit(files, project.files);
  return {
    files,
    parsedFiles: project.files,
    graph,
    dependencies,
    audit,
    parseErrors: project.errors,
    parseMs: project.parseMs,
  };
}
