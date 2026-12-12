import type {
  ArchitectureGraph,
  DependencyRef,
  Finding,
  FindingCategory,
  HealthDimension,
  HealthPassport,
  HealthSnapshot,
  HealthVerdict,
  PassportAxis,
  ParseCoverage,
  SourceFile,
} from '../types';
import { clamp } from '../utils/hash';
import { snapshotKey } from './key';
import { stableFindingFingerprint } from './verification';
import { describeParseCoverage, incompleteParse } from './parseCoverage';

export const HEALTH_DIMENSION_LABEL: Record<HealthDimension, string> = {
  security: '安全',
  supply: '供应链',
  deploy: '部署',
  architecture: '架构健康',
  visual: '视觉规范',
};

export const HEALTH_DIMENSION_ORDER: HealthDimension[] = [
  'security',
  'supply',
  'deploy',
  'architecture',
  'visual',
];

/** 加权系数显式写死，保证同一输入逐字节同一结果；调整时必须同步 docs/SPEC.md。 */
const WEIGHTS: Record<HealthDimension, number> = {
  security: 0.3,
  supply: 0.2,
  deploy: 0.22,
  architecture: 0.14,
  visual: 0.14,
};

const CATEGORY_BY_DIMENSION: Record<'security' | 'deploy' | 'visual', FindingCategory[]> = {
  security: ['secret', 'permission', 'xss'],
  deploy: ['deploy'],
  visual: ['visual'],
};

export interface HealthInput {
  parseCoverage?: ParseCoverage;
  label: string;
  files: SourceFile[];
  graph: ArchitectureGraph;
  findings: Finding[];
  dependencies: DependencyRef[];
  supplyDegraded: boolean;
  preset: string;
  projectId?: string;
  historyAliases?: string[];
}

function countSeverity(findings: Finding[]): { blockers: number; warnings: number; missing: number } {
  let blockers = 0;
  let warnings = 0;
  let missing = 0;
  for (const finding of findings) {
    if (finding.severity === 'blocker') blockers += 1;
    else if (finding.severity === 'warning') warnings += 1;
    else missing += 1;
  }
  return { blockers, warnings, missing };
}

function categoryScore(
  findings: Finding[],
  categories: FindingCategory[],
  weights: { blocker: number; warning: number; missing: number },
): number {
  let score = 100;
  for (const finding of findings) {
    if (!categories.includes(finding.category)) continue;
    if (finding.severity === 'blocker') score -= weights.blocker;
    else if (finding.severity === 'warning') score -= weights.warning;
    else score -= weights.missing;
  }
  return clamp(Math.round(score), 0, 100);
}

function architectureScore(graph: ArchitectureGraph): number {
  const nodeCount = graph.nodes.filter((node) => node.kind === 'file').length;
  const edgeCount = graph.edges.length;
  let score = 100;
  score -= Math.min(40, graph.cycleComponentCount * 12);
  score -= Math.min(24, graph.unresolved.length * 4);
  if (nodeCount > 4 && edgeCount / nodeCount < 0.7) score -= 6;
  return clamp(Math.round(score), 0, 100);
}

export interface HealthScore {
  readiness: number;
  dimensions: Record<HealthDimension, number>;
  blockers: number;
  warnings: number;
  missing: number;
  supplyBlockers: number;
}

/** 纯评分核心：不读时间、不读存储，供快照与修复预演共用同一口径。 */
export function scoreHealth(input: Omit<HealthInput, 'label'>, findings: Finding[]): HealthScore {
  const supplyFindings = findings.filter(
    (finding) => finding.category === 'dependency' || finding.origin === 'supply',
  );
  const totals = countSeverity(findings);
  const supplyBlockers = supplyFindings.filter((finding) => finding.severity === 'blocker').length;

  const dimensions: Record<HealthDimension, number> = {
    security: categoryScore(findings, CATEGORY_BY_DIMENSION.security, {
      blocker: 18,
      warning: 6,
      missing: 2,
    }),
    supply:
      input.dependencies.length === 0
        ? 100
        : clamp(
            Math.round(
              categoryScore(supplyFindings, ['dependency'], { blocker: 18, warning: 6, missing: 2 }) -
                (input.supplyDegraded ? 15 : 0),
            ),
            0,
            100,
          ),
    deploy: categoryScore(findings, CATEGORY_BY_DIMENSION.deploy, {
      blocker: 20,
      warning: 8,
      missing: 2,
    }),
    architecture: architectureScore(input.graph),
    visual: categoryScore(findings, CATEGORY_BY_DIMENSION.visual, {
      blocker: 14,
      warning: 6,
      missing: 2,
    }),
  };

  let readiness = Math.round(
    HEALTH_DIMENSION_ORDER.reduce((sum, id) => sum + dimensions[id] * WEIGHTS[id], 0),
  );

  // 阻断门槛：安全 / 部署存在阻断时不允许进入放行区间；供应链阻断同理。
  const securityBlockers = findings.filter(
    (finding) =>
      finding.severity === 'blocker' && CATEGORY_BY_DIMENSION.security.includes(finding.category),
  ).length;
  const deployBlockers = findings.filter(
    (finding) => finding.severity === 'blocker' && finding.category === 'deploy',
  ).length;
  if (securityBlockers > 0 || deployBlockers > 0) readiness = Math.min(readiness, 64);
  else if (supplyBlockers > 0) readiness = Math.min(readiness, 74);

  return {
    readiness: clamp(readiness, 0, 100),
    dimensions,
    blockers: totals.blockers,
    warnings: totals.warnings,
    missing: totals.missing,
    supplyBlockers,
  };
}

export function computeHealthSnapshot(input: HealthInput): HealthSnapshot {
  const findings = input.findings.filter((finding) => finding.origin !== 'semantic');
  const score = scoreHealth(input, findings);
  const { dimensions, readiness } = score;
  const totals = { blockers: score.blockers, warnings: score.warnings, missing: score.missing };
  const supplyFindings = findings.filter(
    (finding) => finding.category === 'dependency' || finding.origin === 'supply',
  );
  const supplyBlockers = score.supplyBlockers;
  const riskyPackages = [
    ...new Set(
      supplyFindings
        .filter((finding) => finding.severity !== 'missing')
        .map((finding) => finding.scope.packageName ?? finding.file)
        .filter((name) => name.length > 0),
    ),
  ].sort();
  const loc = input.files.reduce((sum, file) => sum + file.content.split('\n').length, 0);

  return {
    key: snapshotKey(input.files),
    parseCoverage: input.parseCoverage,
    projectId: input.projectId,
    historyAliases: input.historyAliases ? [...new Set(input.historyAliases)].sort() : undefined,
    filePaths: input.files.map((file) => file.path).sort(),
    edgeIds: input.graph.edges.map((edge) => edge.id).sort(),
    findingIds: findings.map((finding) => finding.id).sort(),
    findingSeverities: Object.fromEntries(findings.map(finding => [finding.id, finding.severity])),
    findingFingerprints: findings.map(stableFindingFingerprint).sort(),
    layerFiles: {
      ui: input.graph.layerStats.ui.files,
      logic: input.graph.layerStats.logic.files,
      data: input.graph.layerStats.data.files,
      external: input.graph.layerStats.external.files,
    },
    label: input.label,
    capturedAt: new Date().toISOString(),
    readiness,
    dimensions,
    blockers: totals.blockers,
    warnings: totals.warnings,
    missing: totals.missing,
    findings: findings.length,
    files: input.files.length,
    loc,
    cycles: input.graph.cycleComponentCount,
    unresolved: input.graph.unresolved.length,
    packages: input.dependencies.length,
    riskyPackages,
    supplyBlockers,
    supplyDegraded: input.supplyDegraded,
    preset: input.preset,
  };
}

export function verdictOf(readiness: number, blockers: number): HealthVerdict {
  if (blockers > 0) return readiness >= 70 ? 'conditional' : readiness >= 50 ? 'revise' : 'block';
  if (readiness >= 85) return 'pass';
  if (readiness >= 70) return 'conditional';
  if (readiness >= 50) return 'revise';
  return 'block';
}

const VERDICT_LABEL: Record<HealthVerdict, string> = {
  incomplete: '检查范围不完整',
  pass: '可上线',
  conditional: '有条件放行',
  revise: '建议修复后再上线',
  block: '暂缓上线',
};

const SEAL_LABEL: Record<HealthVerdict, string> = {
  incomplete: 'PARTIAL',
  pass: 'PASS',
  conditional: 'CONDITIONAL',
  revise: 'REVISE',
  block: 'BLOCK',
};

export function buildHealthPassport(snapshot: HealthSnapshot): HealthPassport {
  const axes: PassportAxis[] = HEALTH_DIMENSION_ORDER.map((id) => ({
    id,
    label: HEALTH_DIMENSION_LABEL[id],
    value: snapshot.dimensions[id],
  }));
  const partial = incompleteParse(snapshot.parseCoverage, snapshot.files);
  const verdict = partial ? 'incomplete' : verdictOf(snapshot.readiness, snapshot.blockers);

  const resolutions: string[] = [];
  if (partial) resolutions.push(snapshot.parseCoverage?.textOnly === snapshot.files ? '补充支持结构解析的源码后复检' : '修正解析告警后重新扫描');
  if (snapshot.blockers > 0) resolutions.push(`清零 ${snapshot.blockers} 项阻断缺陷`);
  if (snapshot.riskyPackages.length > 0) {
    resolutions.push(`移除或升级 ${snapshot.riskyPackages.length} 个高风险依赖`);
  }
  if (snapshot.cycles > 0) resolutions.push(`拆分 ${snapshot.cycles} 组循环依赖`);
  if (snapshot.unresolved > 0) resolutions.push(`补全 ${snapshot.unresolved} 处未解析导入`);
  if (snapshot.warnings > 0) resolutions.push(`收敛 ${snapshot.warnings} 项警示`);
  if (resolutions.length === 0) {
    resolutions.push(
      snapshot.supplyDegraded && snapshot.packages > 0
        ? '供应链核验降级，请联网补齐依赖证据'
        : snapshot.riskyPackages.length === 0 && snapshot.packages > 0
        ? '供应链已完成核验，保持当前结构'
        : '维持当前结构，按契约执行增量修改',
    );
  }

  let headline: string;
  if (partial) {
    headline = describeParseCoverage(snapshot.parseCoverage, snapshot.files);
  } else if (snapshot.blockers > 0) {
    headline = `${snapshot.blockers} 项阻断缺陷需要清零后发布`;
  } else if (snapshot.warnings > 0) {
    headline = `${snapshot.warnings} 项警示建议在发布前处理`;
  } else if (snapshot.files === 0) {
    headline = '尚未接入源码';
  } else if (!snapshot.parseCoverage) {
    headline = '历史快照未记录解析范围，可重新扫描补齐证据';
  } else {
    headline = `${snapshot.files} 个文件完成端侧审计，未发现阻断级问题`;
  }

  return {
    label: snapshot.label,
    fingerprint: snapshot.key,
    generatedAt: snapshot.capturedAt,
    readiness: snapshot.readiness,
    verdict,
    parseCoverage: snapshot.parseCoverage,
    verdictLabel: VERDICT_LABEL[verdict],
    sealLabel: SEAL_LABEL[verdict],
    axes,
    blockers: snapshot.blockers,
    warnings: snapshot.warnings,
    files: snapshot.files,
    loc: snapshot.loc,
    packages: snapshot.packages,
    packageRisks: snapshot.riskyPackages.length,
    cycles: snapshot.cycles,
    headline,
    resolutions,
  };
}
