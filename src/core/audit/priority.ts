import { computeBlastRadius, computePackageBlastRadius } from '../graph/blastRadius';
import type { ArchitectureGraph, BlastRadius, Finding, SourceFile } from '../types';
import { clamp } from '../utils/hash';

export interface PriorityReason {
  label: string;
  points: number;
  evidence: string;
}

export interface PrioritizedFinding {
  finding: Finding;
  blast: BlastRadius;
  score: number;
  entryReachable: boolean;
  reasons: PriorityReason[];
}

const SEVERITY = { blocker: 60, warning: 30, missing: 10 } as const;
const SEVERITY_RANK = { blocker: 0, warning: 1, missing: 2 } as const;

export function blastForFinding(
  finding: Finding,
  graph: ArchitectureGraph,
  files: SourceFile[],
): BlastRadius {
  if (finding.scope.kind === 'package' && finding.scope.packageName) {
    return computePackageBlastRadius(
      graph,
      files,
      finding.scope.packageName,
      finding.scope.packageFix ?? 'upgrade',
      finding,
    );
  }
  return computeBlastRadius(graph, files, finding.file, finding);
}

export function prioritizeFinding(
  finding: Finding,
  graph: ArchitectureGraph,
  files: SourceFile[],
): PrioritizedFinding {
  const blast = blastForFinding(finding, graph, files);
  const entryReachable =
    graph.entryPaths.includes(finding.file) ||
    graph.entryPaths.some(
      (path) => blast.directImporters.includes(path) || blast.transitiveImporters.includes(path),
    );
  const targetCost = Math.min(12, Math.max(0, blast.surgicalTargets.length - 1) * 2);
  const reasons: PriorityReason[] = [
    {
      label: '严重度',
      points: SEVERITY[finding.severity],
      evidence: `${finding.severity} / ${finding.ruleId}`,
    },
    {
      label: '影响范围',
      points: Math.round(blast.score * 0.3),
      evidence: `冲击指数 ${blast.score} · ${blast.metrics.affectedFiles} 个波及文件`,
    },
    {
      label: '置信度',
      points: finding.confidence === 'high' ? 6 : 2,
      evidence: finding.confidence === 'high' ? '高置信规则证据' : '中等置信，需要人工复核',
    },
  ];
  if (entryReachable) {
    reasons.push({
      label: '入口可达',
      points: 10,
      evidence: '目标本身或其依赖调用方可连接到应用入口',
    });
  }
  if (blast.metrics.cycleMembers > 0) {
    reasons.push({
      label: '循环耦合',
      points: 6,
      evidence: `${blast.metrics.cycleMembers} 个影响文件位于 SCC`,
    });
  }
  if (targetCost > 0) {
    reasons.push({
      label: '修复成本',
      points: -targetCost,
      evidence: `需要同步修改 ${blast.surgicalTargets.length} 个靶点`,
    });
  }
  const score = clamp(
    reasons.reduce((sum, reason) => sum + reason.points, 0),
    0,
    100,
  );
  return { finding, blast, score, entryReachable, reasons };
}

/** 仅用于处理顺序，不参与健康分、契约 ID 或分析结果。 */
export function prioritizeFindings(
  findings: Finding[],
  graph: ArchitectureGraph,
  files: SourceFile[],
): PrioritizedFinding[] {
  return findings
    .map((finding) => prioritizeFinding(finding, graph, files))
    .sort(
      (a, b) =>
        b.score - a.score ||
        SEVERITY_RANK[a.finding.severity] - SEVERITY_RANK[b.finding.severity] ||
        a.finding.id.localeCompare(b.finding.id),
    );
}
