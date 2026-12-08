import type { PackageEvidencePatch, PackageQuery } from '../types';

interface SeedEntry extends PackageEvidencePatch {
  ecosystem: 'npm' | 'PyPI';
  name: string;
}

function key(ecosystem: string, name: string, version?: string): string {
  return `${ecosystem}:${name.toLowerCase()}@${version ?? 'latest'}`;
}

/**
 * 离线精选兜底：只包含公开、可复核的已知风险片段，不包含任何样本扫描结果。
 * 在线查询恢复后仍以 OSV / deps.dev / npm Registry 为准。
 */
const SEEDS: Record<string, SeedEntry> = {
  [key('npm', 'axios', '0.21.1')]: {
    ecosystem: 'npm',
    name: 'axios',
    found: true,
    latestVersion: '1.22.0',
    licenses: ['MIT'],
    scorecard: 7.7,
    createdAt: '2014-08-29T23:08:36.810Z',
    sources: ['offline-seed'],
    vulnerabilities: [
      {
        id: 'CVE-2020-28168',
        summary: 'axios 代理与重定向处理存在 SSRF 绕过风险（离线精选）',
        severity: 'HIGH',
        url: 'https://nvd.nist.gov/vuln/detail/CVE-2020-28168',
        fixed: '0.21.2',
      },
    ],
  },
  [key('npm', 'lodash', '4.17.20')]: {
    ecosystem: 'npm',
    name: 'lodash',
    found: true,
    latestVersion: '4.17.21',
    licenses: ['MIT'],
    createdAt: '2012-04-23T00:00:00.000Z',
    sources: ['offline-seed'],
    vulnerabilities: [
      {
        id: 'CVE-2021-23337',
        summary: 'lodash template 命令注入（离线精选）',
        severity: 'HIGH',
        url: 'https://nvd.nist.gov/vuln/detail/CVE-2021-23337',
        fixed: '4.17.21',
      },
    ],
  },
  [key('PyPI', 'requests', '2.19.0')]: {
    ecosystem: 'PyPI',
    name: 'requests',
    found: true,
    latestVersion: '2.32.5',
    licenses: ['Apache-2.0'],
    sources: ['offline-seed'],
    vulnerabilities: [
      {
        id: 'CVE-2018-18074',
        summary: 'requests 在重定向时可能泄露 Authorization 头（离线精选）',
        severity: 'HIGH',
        url: 'https://nvd.nist.gov/vuln/detail/CVE-2018-18074',
        fixed: '2.20.0',
      },
      {
        id: 'CVE-2023-32681',
        summary: 'requests 代理场景下可能泄露 Proxy-Authorization（离线精选）',
        severity: 'MODERATE',
        url: 'https://nvd.nist.gov/vuln/detail/CVE-2023-32681',
        fixed: '2.31.0',
      },
    ],
  },
  [key('npm', 'react')]: {
    ecosystem: 'npm',
    name: 'react',
    found: true,
    licenses: ['MIT'],
    sources: ['offline-seed'],
  },
  [key('PyPI', 'requests')]: {
    ecosystem: 'PyPI',
    name: 'requests',
    found: true,
    licenses: ['Apache-2.0'],
    sources: ['offline-seed'],
  },
};

export function offlineSeedPatch(query: PackageQuery): PackageEvidencePatch | undefined {
  const versions = [query.version, 'latest'].filter((value): value is string => Boolean(value));
  for (const version of versions) {
    const seed = SEEDS[key(query.ecosystem, query.name, version)];
    if (!seed) continue;
    return {
      found: seed.found,
      latestVersion: seed.latestVersion,
      licenses: seed.licenses,
      scorecard: seed.scorecard,
      createdAt: seed.createdAt,
      vulnerabilities: seed.vulnerabilities,
      sources: seed.sources,
    };
  }
  return undefined;
}
