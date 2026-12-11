import type { DependencyRef, Finding, PackageEvidence, Severity } from '../types';
import { dependencyKey } from './manifests';

function severityOfVulnerabilities(evidence: PackageEvidence): Severity {
  const max = evidence.vulnerabilities[0]?.severity;
  return max === 'CRITICAL' || max === 'HIGH' ? 'blocker' : 'warning';
}

function isGpl(license: string): boolean {
  return /^(A?GPL)/i.test(license.trim()) && !/^LGPL/i.test(license.trim());
}

function excerptOf(dependency: DependencyRef): string {
  if (dependency.section === 'requirements') return `${dependency.name}${dependency.version}`;
  return `"${dependency.name}": "${dependency.version}"`;
}

function rulesFor(evidence: PackageEvidence): { ruleId: string; title: string; cwe: string; severity: Severity; confidence: 'high' | 'medium' } | null {
  if (evidence.risk === 'ok' || evidence.risk === 'unknown') return null;
  if (!evidence.found) {
    return {
      ruleId: 'SUP-001',
      title: 'AI 幻觉包 / 不存在的依赖',
      cwe: 'CWE-829',
      severity: 'blocker',
      confidence: 'high',
    };
  }
  if (evidence.vulnerabilities.length > 0) {
    return {
      ruleId: 'SUP-002',
      title: '依赖存在已知漏洞',
      cwe: 'CWE-1395',
      severity: severityOfVulnerabilities(evidence),
      confidence: 'high',
    };
  }
  if (evidence.licenses.some(isGpl)) {
    return {
      ruleId: 'SUP-004',
      title: 'GPL / AGPL 许可证传染风险',
      cwe: 'CWE-1059',
      severity: 'blocker',
      confidence: 'high',
    };
  }
  if ((evidence.ageDays ?? 999) < 30 || (evidence.distance !== undefined && evidence.distance > 0 && evidence.distance <= 2)) {
    return {
      ruleId: 'SUP-003',
      title: '疑似 Slopsquatting / 拼写仿冒',
      cwe: 'CWE-829',
      severity: evidence.ageDays !== undefined && evidence.ageDays < 30 ? 'blocker' : 'warning',
      confidence: 'medium',
    };
  }
  if (typeof evidence.scorecard === 'number' && evidence.scorecard < 5) {
    return {
      ruleId: 'SUP-005',
      title: '开源维护成熟度偏低',
      cwe: 'CWE-1357',
      severity: 'warning',
      confidence: 'medium',
    };
  }
  return null;
}

function suggestionFor(evidence: PackageEvidence, ruleId: string): string {
  if (ruleId === 'SUP-001') {
    return `从依赖清单删除 ${evidence.packageName}，并移除所有 import；若确实需要该能力，改用官方仓库可核验的包。`;
  }
  if (ruleId === 'SUP-002') {
    const target = evidence.safeVersion ?? evidence.latestVersion;
    return target
      ? `升级 ${evidence.packageName} 到 ${target} 或更高版本；升级后执行构建、类型检查与最小回归，确认破坏性变更。`
      : `升级 ${evidence.packageName} 到最新安全版本；先核对官方安全公告与 changelog。`;
  }
  if (ruleId === 'SUP-004') {
    return `将 ${evidence.packageName} 替换为 MIT / Apache-2.0 等宽松许可证的等价实现；无法替换时交由法务确认隔离边界。`;
  }
  if (ruleId === 'SUP-003') {
    return `核验 ${evidence.packageName} 的维护者、仓库与发布历史；若非预期依赖，立即移除并锁定官方包名。`;
  }
  return `降低对 ${evidence.packageName} 的依赖深度，优先选择 OpenSSF Scorecard 更高、维护活跃的包。`;
}

function detailFor(evidence: PackageEvidence): string {
  const parts = [
    `${evidence.ecosystem} ${evidence.packageName}@${evidence.resolvedVersion ?? evidence.requestedVersion ?? 'unknown'}`,
    evidence.latestVersion ? `最新 ${evidence.latestVersion}` : '',
    evidence.safeVersion ? `最小安全版本 ${evidence.safeVersion}` : '',
    evidence.licenses.length > 0 ? `许可证 ${evidence.licenses.join(' / ')}` : '',
    typeof evidence.scorecard === 'number' ? `Scorecard ${evidence.scorecard.toFixed(1)}` : '',
    evidence.ageDays !== undefined ? `注册 ${evidence.ageDays} 天` : '',
    evidence.reasons.join('；'),
  ].filter(Boolean);
  const vulns = evidence.vulnerabilities
    .slice(0, 6)
    .map((item) => `${item.id}（${item.severity}${item.fixed ? `，fixed ${item.fixed}` : ''}）`)
    .join('；');
  if (vulns) parts.push(`漏洞：${vulns}`);
  return parts.join(' · ');
}

/** 供应链结果 → 现有 Finding 列表；不联网、不写死结果。 */
export function buildSupplyFindings(
  dependencies: DependencyRef[],
  evidence: Record<string, PackageEvidence>,
): Finding[] {
  const findings: Finding[] = [];
  for (const dependency of dependencies) {
    const item = evidence[dependencyKey(dependency.ecosystem, dependency.name)];
    if (!item) continue;
    const rule = rulesFor(item);
    if (!rule) continue;
    const id = `${rule.ruleId}:${dependency.manifestPath}:${dependency.line}:1`;
    findings.push({
      id,
      ruleId: rule.ruleId,
      category: 'dependency',
      cwe: rule.cwe,
      severity: rule.severity,
      confidence: rule.confidence,
      title: rule.title,
      detail: detailFor(item),
      file: dependency.manifestPath,
      line: dependency.line,
      column: 1,
      excerpt: excerptOf(dependency),
      suggestion: suggestionFor(item, rule.ruleId),
      scope: {
        kind: 'package',
        packageName: item.packageName,
        ecosystem: item.ecosystem,
        packageFix: rule.ruleId === 'SUP-001' || rule.ruleId === 'SUP-003' ? 'remove' : 'upgrade',
      },
      origin: 'supply',
      supply: {
        packageName: item.packageName,
        ecosystem: item.ecosystem,
        requestedVersion: dependency.version,
        resolvedVersion: item.resolvedVersion,
        latestVersion: item.latestVersion,
        safeVersion: item.safeVersion,
        licenses: item.licenses,
        scorecard: item.scorecard,
        vulnerabilities: item.vulnerabilities.map((vuln) => ({
          id: vuln.id,
          severity: vuln.severity,
          fixed: vuln.fixed,
        })),
        reasons: item.reasons,
      },
    });
  }
  return findings.sort(
    (a, b) =>
      ({ blocker: 0, warning: 1, missing: 2 }[a.severity] - { blocker: 0, warning: 1, missing: 2 }[b.severity]) ||
      a.file.localeCompare(b.file) ||
      a.line - b.line,
  );
}

/**
 * 没有对应 Finding 时，按供应链证据推断包级冲击波模式：
 * 不存在、抢注、仿冒或幻觉包 → 移除；其余 → 升级。
 */
export function packageFixForEvidence(evidence: PackageEvidence | undefined): 'upgrade' | 'remove' {
  if (evidence && (!evidence.found || evidence.reasons.some((reason) => /抢注|仿冒|幻觉/.test(reason)))) {
    return 'remove';
  }
  return 'upgrade';
}
