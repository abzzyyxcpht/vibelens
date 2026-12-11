import type { PackageEvidencePatch, PackageQuery } from '../types';
import { cleanVersion } from './manifests';

const DEPS_BASE = 'https://api.deps.dev/v3';
const REQUEST_TIMEOUT_MS = 8000;

interface DepsVersionKey {
  version: string;
}

interface DepsVersionEntry {
  versionKey?: DepsVersionKey;
  publishedAt?: string;
  isDefault?: boolean;
}

interface DepsPackageResponse {
  versions?: DepsVersionEntry[];
}

interface DepsVersionResponse {
  versionKey?: DepsVersionKey;
  publishedAt?: string;
  isDeprecated?: boolean;
  deprecatedReason?: string;
  licenses?: string[];
  relatedProjects?: { projectKey?: { id?: string } }[];
}

interface DepsProjectResponse {
  scorecard?: { overallScore?: number };
}

function systemFor(ecosystem: PackageQuery['ecosystem']): string {
  if (ecosystem === 'npm') return 'npm';
  if (ecosystem === 'Go') return 'go';
  return 'pypi';
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`deps.dev HTTP ${response.status}`);
  return (await response.json()) as T;
}

async function fetchScorecard(projectId: string): Promise<number | undefined> {
  try {
    const project = await fetchJson<DepsProjectResponse>(`${DEPS_BASE}/projects/${encodeURIComponent(projectId)}`);
    const score = project.scorecard?.overallScore;
    return typeof score === 'number' ? score : undefined;
  } catch {
    return undefined;
  }
}

/** deps.dev v3：存在性、版本历史、SPDX 许可证与 OpenSSF Scorecard。 */
export async function lookupDepsDev(query: PackageQuery): Promise<PackageEvidencePatch> {
  const system = systemFor(query.ecosystem);
  let pkg: DepsPackageResponse;
  try {
    pkg = await fetchJson<DepsPackageResponse>(
      `${DEPS_BASE}/systems/${system}/packages/${encodeURIComponent(query.name)}`,
    );
  } catch (error) {
    if (error instanceof Error && error.message.includes('404')) {
      return { found: false, sources: ['deps.dev v3'] };
    }
    throw error;
  }

  const versions = pkg.versions ?? [];
  if (versions.length === 0) {
    return { found: false, sources: ['deps.dev v3'] };
  }
  const requested = cleanVersion(query.version);
  const latestEntry = versions.find((entry) => entry.isDefault) ?? versions[versions.length - 1];
  const targetEntry = requested
    ? versions.find((entry) => entry.versionKey?.version === requested) ?? latestEntry
    : latestEntry;
  const resolvedVersion = targetEntry?.versionKey?.version;
  const latestVersion = latestEntry?.versionKey?.version;

  const patch: PackageEvidencePatch = {
    found: true,
    latestVersion,
    resolvedVersion,
    sources: ['deps.dev v3'],
  };
  if (resolvedVersion) {
    try {
      const version = await fetchJson<DepsVersionResponse>(
        `${DEPS_BASE}/systems/${system}/packages/${encodeURIComponent(query.name)}/versions/${encodeURIComponent(resolvedVersion)}`,
      );
      patch.licenses = (version.licenses ?? []).filter(Boolean);
      patch.latestPublishedAt = version.publishedAt ?? targetEntry?.publishedAt;
      if (version.isDeprecated) patch.deprecated = version.deprecatedReason || 'deprecated';
      const projectId = version.relatedProjects?.find((item) => item.projectKey?.id)?.projectKey?.id;
      if (projectId) {
        const scorecard = await fetchScorecard(projectId);
        if (typeof scorecard === 'number') patch.scorecard = scorecard;
      }
    } catch {
      /* 版本详情失败不影响包存在性 */
    }
  }
  const earliest = versions
    .map((entry) => entry.publishedAt)
    .filter((value): value is string => Boolean(value))
    .sort()[0];
  if (earliest) patch.createdAt = earliest;
  return patch;
}
