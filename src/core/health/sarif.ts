import { maskSecret } from '../audit/helpers';
import { CATEGORY_LABEL } from '../types';
import type { Finding, FindingCategory, HealthPassport } from '../types';
import { fnv1a, formatNumber } from '../utils/hash';

const SARIF_SCHEMA = 'https://json.schemastore.org/sarif-2.1.0.json' as const;
const SARIF_VERSION = '2.1.0' as const;
const DEFAULT_TOOL_VERSION = '1.0.0-rc.1';
const TOOL_INFORMATION_URI = 'https://github.com/abzzyyxcpht/vibelens' as const;

function toArtifactUri(filePath: string): string {
  return filePath
    .replace(/\\/g, '/')
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

const SECURITY_CATEGORIES: ReadonlySet<FindingCategory> = new Set([
  'secret',
  'permission',
  'xss',
  'dependency',
  'logic',
]);

export type SarifLevel = 'error' | 'warning' | 'note';

const LEVEL_PRIORITY: Record<SarifLevel, number> = {
  error: 0,
  warning: 1,
  note: 2,
};

export interface SarifReportInput {
  label: string;
  findings: Finding[];
  version?: string;
}

export interface SarifMessage {
  text: string;
}

export interface SarifReportingDescriptor {
  id: string;
  name: string;
  shortDescription: SarifMessage;
  fullDescription: SarifMessage;
  help: SarifMessage;
  defaultConfiguration: {
    level: SarifLevel;
  };
  properties: {
    tags: string[];
    category: FindingCategory;
    cwe: string;
    precision: 'high' | 'medium';
  };
}

export interface SarifLocation {
  physicalLocation: {
    artifactLocation: {
      uri: string;
    };
    region: {
      startLine: number;
      startColumn: number;
    };
  };
}

export interface SarifResult {
  ruleId: string;
  ruleIndex: number;
  level: SarifLevel;
  message: SarifMessage;
  locations: SarifLocation[];
  partialFingerprints: {
    primaryLocationLineHash: string;
  };
  properties: {
    origin: Finding['origin'];
    category: FindingCategory;
    cwe: string;
    severity: Finding['severity'];
    confidence: Finding['confidence'];
    findingId: string;
  };
}

export interface SarifRun {
  tool: {
    driver: {
      name: 'VibeLens';
      fullName: '码镜 VibeLens Layer 0';
      version: string;
      informationUri: string;
      rules: SarifReportingDescriptor[];
    };
  };
  automationDetails: {
    id: string;
    description: SarifMessage;
  };
  results: SarifResult[];
  properties: {
    projectLabel: string;
  };
}

export interface SarifReport extends Record<string, unknown> {
  $schema: 'https://json.schemastore.org/sarif-2.1.0.json';
  version: '2.1.0';
  runs: [SarifRun];
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareFindings(a: Finding, b: Finding): number {
  return (
    compareText(a.file, b.file) ||
    a.line - b.line ||
    compareText(a.ruleId, b.ruleId) ||
    compareText(a.id, b.id)
  );
}

function mapFindingLevel(finding: Finding): SarifLevel {
  if (finding.origin === 'semantic') return 'note';
  if (finding.severity === 'blocker') return 'error';
  if (finding.severity === 'warning') return 'warning';
  return 'note';
}

function collectSecretLiterals(findings: Finding[]): string[] {
  const unique = new Set<string>();
  for (const finding of findings) {
    const literal = finding.scope.literal;
    if (typeof literal === 'string' && literal.length > 0) {
      unique.add(literal);
    }
  }
  return [...unique].sort((a, b) => b.length - a.length || compareText(a, b));
}

function sanitizeSecrets(text: string, allLiterals: string[], ownLiteral?: string): string {
  let cleaned = text;
  if (typeof ownLiteral === 'string' && ownLiteral.length > 0 && cleaned.includes(ownLiteral)) {
    cleaned = cleaned.split(ownLiteral).join(maskSecret(ownLiteral));
  }
  for (const literal of allLiterals) {
    if (literal.length < 4) continue;
    if (cleaned.includes(literal)) {
      cleaned = cleaned.split(literal).join(maskSecret(literal));
    }
  }
  return cleaned;
}

function normalizeCweTag(cwe: string): string | null {
  const match = /^CWE-(\d+)$/i.exec(cwe.trim());
  if (!match) return null;
  return `external/cwe/cwe-${match[1].padStart(3, '0')}`;
}

function buildRuleTags(group: Finding[]): string[] {
  const tags = new Set<string>();
  for (const finding of group) {
    if (finding.cwe) {
      tags.add(finding.cwe);
      const cweTag = normalizeCweTag(finding.cwe);
      if (cweTag) tags.add(cweTag);
    }
    tags.add(finding.category);
    if (SECURITY_CATEGORIES.has(finding.category)) {
      tags.add('security');
    }
  }
  return [...tags].sort(compareText);
}

function buildResultMessage(finding: Finding, allLiterals: string[]): string {
  const ownLiteral = finding.scope.literal;
  const title = sanitizeSecrets(finding.title, allLiterals, ownLiteral).trim();
  const detail = sanitizeSecrets(finding.detail, allLiterals, ownLiteral).trim();
  const suggestion = sanitizeSecrets(finding.suggestion, allLiterals, ownLiteral).trim();
  const parts: string[] = [];
  if (title) parts.push(title);
  if (detail) parts.push(detail);
  if (suggestion) parts.push(`修复建议：${suggestion}`);
  return parts.join('\n');
}

function buildRuleDescriptors(
  sortedFindings: Finding[],
  allLiterals: string[],
): { rules: SarifReportingDescriptor[]; indexById: Map<string, number> } {
  const grouped = new Map<string, Finding[]>();
  for (const finding of sortedFindings) {
    const existing = grouped.get(finding.ruleId);
    if (existing) existing.push(finding);
    else grouped.set(finding.ruleId, [finding]);
  }

  const sortedIds = [...grouped.keys()].sort(compareText);
  const rules: SarifReportingDescriptor[] = [];
  const indexById = new Map<string, number>();

  for (const ruleId of sortedIds) {
    const group = grouped.get(ruleId) ?? [];
    const primary = group[0];
    if (!primary) continue;

    const ownLiteral = primary.scope.literal;
    const title = sanitizeSecrets(primary.title, allLiterals, ownLiteral).trim() || ruleId;
    const detail = sanitizeSecrets(primary.detail, allLiterals, ownLiteral).trim();
    const suggestion = sanitizeSecrets(primary.suggestion, allLiterals, ownLiteral).trim();
    const categoryLabel = CATEGORY_LABEL[primary.category];
    const fullDescriptionText = detail
      ? `${title}（${categoryLabel}，${primary.cwe}）：${detail}`
      : `${title}（${categoryLabel}，${primary.cwe}）`;

    let level: SarifLevel = 'note';
    for (const item of group) {
      const candidate = mapFindingLevel(item);
      if (LEVEL_PRIORITY[candidate] < LEVEL_PRIORITY[level]) {
        level = candidate;
      }
    }

    const precision: 'high' | 'medium' = group.some((item) => item.confidence === 'high') ? 'high' : 'medium';

    indexById.set(ruleId, rules.length);
    rules.push({
      id: ruleId,
      name: title,
      shortDescription: { text: title },
      fullDescription: { text: fullDescriptionText },
      help: { text: suggestion || title },
      defaultConfiguration: { level },
      properties: {
        tags: buildRuleTags(group),
        category: primary.category,
        cwe: primary.cwe,
        precision,
      },
    });
  }

  return { rules, indexById };
}

/** 构造符合 OASIS SARIF 2.1.0 与 GitHub Code Scanning 规范的确定性审计对象。 */
export function buildSarifReport(input: SarifReportInput): SarifReport {
  const sortedFindings = [...input.findings].sort(compareFindings);
  const allLiterals = collectSecretLiterals(sortedFindings);
  const { rules, indexById } = buildRuleDescriptors(sortedFindings, allLiterals);

  const results: SarifResult[] = sortedFindings.map((finding) => {
    const startLine = Number.isFinite(finding.line) ? Math.max(1, Math.round(finding.line)) : 1;
    const startColumn =
      Number.isFinite(finding.column) && finding.column > 0 ? Math.max(1, Math.round(finding.column)) : 1;

    return {
      ruleId: finding.ruleId,
      ruleIndex: indexById.get(finding.ruleId) ?? 0,
      level: mapFindingLevel(finding),
      message: {
        text: buildResultMessage(finding, allLiterals),
      },
      locations: [
        {
          physicalLocation: {
            artifactLocation: {
              uri: toArtifactUri(finding.file),
            },
            region: {
              startLine,
              startColumn,
            },
          },
        },
      ],
      partialFingerprints: {
        primaryLocationLineHash: fnv1a(`${finding.ruleId}|${finding.file}|${finding.line}|${finding.cwe}`),
      },
      properties: {
        origin: finding.origin,
        category: finding.category,
        cwe: finding.cwe,
        severity: finding.severity,
        confidence: finding.confidence,
        findingId: finding.id,
      },
    };
  });

  const safeLabel = sanitizeSecrets(input.label, allLiterals);

  return {
    $schema: SARIF_SCHEMA,
    version: SARIF_VERSION,
    runs: [
      {
        tool: {
          driver: {
            name: 'VibeLens',
            fullName: '码镜 VibeLens Layer 0',
            version: input.version ?? DEFAULT_TOOL_VERSION,
            informationUri: TOOL_INFORMATION_URI,
            rules,
          },
        },
        automationDetails: {
          id: `vibelens/${fnv1a(safeLabel)}`,
          description: {
            text: `码镜 VibeLens Layer 0 安全审计：${safeLabel}`,
          },
        },
        results,
        properties: {
          projectLabel: safeLabel,
        },
      },
    ],
  };
}

/** 序列化确定性 SARIF 2.1.0 JSON 文本，同一输入逐字节一致。 */
export function renderSarifJson(input: SarifReportInput): string {
  return JSON.stringify(buildSarifReport(input), null, 2);
}

function badgeColor(verdict: HealthPassport['verdict']): string {
  if (verdict === 'pass') return '176B4D';
  if (verdict === 'conditional' || verdict === 'incomplete') return '9A5608';
  return 'B42318';
}

function encodeBadgeSegment(value: string): string {
  return encodeURIComponent(value.replace(/-/g, '--').replace(/_/g, '__'));
}

function escapeMarkdownLabel(label: string): string {
  return label.replace(/\s+/g, ' ').trim().replace(/[\\`*_\[\]()<>|~]/g, '\\$&');
}

/** 生成可粘贴至 GitHub README 的精简状态徽标与审计摘要片段。 */
export function renderCiBadgeSnippet(passport: HealthPassport): string {
  const readinessColor = badgeColor(passport.verdict);
  const blockerColor = passport.blockers === 0 ? '176B4D' : 'B42318';
  const readinessValue = encodeBadgeSegment(`${passport.readiness}/100 ${passport.sealLabel}`);
  const readinessBadge = `![VibeLens Readiness](https://img.shields.io/badge/VibeLens-${readinessValue}-${readinessColor}?style=flat-square)`;
  const blockerBadge = `![VibeLens Blockers](https://img.shields.io/badge/Blockers-${passport.blockers}-${blockerColor}?style=flat-square)`;
  const sarifBadge = '![SARIF 2.1.0](https://img.shields.io/badge/SARIF-2.1.0-1F4AE0?style=flat-square)';

  return [
    `${readinessBadge} ${blockerBadge} ${sarifBadge}`,
    '',
    `> **码镜 VibeLens 审计摘要** · ${escapeMarkdownLabel(passport.label)}`,
    `> 就绪分 **${passport.readiness} / 100**（${passport.verdictLabel} · ${passport.sealLabel}）· 阻断 ${passport.blockers} · 警示 ${passport.warnings} · 风险包 ${passport.packageRisks} · 循环依赖 ${passport.cycles} 组`,
    `> 项目指纹 \`${passport.fingerprint}\` · 覆盖 ${passport.files} 文件 / ${formatNumber(passport.loc)} 行 · 兼容 OASIS SARIF 2.1.0`,
  ].join('\n');
}
