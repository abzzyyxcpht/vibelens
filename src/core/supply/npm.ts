import type { PackageEvidencePatch, PackageQuery } from '../types';
import { findClosestPopular } from './similarity';

const REGISTRY_BASE = 'https://registry.npmjs.org';
const REQUEST_TIMEOUT_MS = 8000;

interface NpmLatest {
  version?: string;
  license?: string | { type?: string };
}

interface NpmDocument {
  time?: Record<string, string>;
}

function licenseOf(value: string | { type?: string } | undefined): string[] {
  if (!value) return [];
  if (typeof value === 'string') return [value];
  return value.type ? [value.type] : [];
}

async function fetchJson<T>(url: string, timeoutMs = REQUEST_TIMEOUT_MS): Promise<T> {
  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (response.status === 404) throw new Error('404');
  if (!response.ok) throw new Error(`npm registry HTTP ${response.status}`);
  return (await response.json()) as T;
}

/** npm Registry：用 /latest 做存在性/版本核验；仅对疑似仿冒包补查注册时间，避免拉取巨型全量文档。 */
export async function lookupNpmRegistry(query: PackageQuery): Promise<PackageEvidencePatch> {
  if (query.ecosystem !== 'npm') return { sources: ['npm registry'] };
  let latest: NpmLatest;
  try {
    latest = await fetchJson<NpmLatest>(`${REGISTRY_BASE}/${encodeURIComponent(query.name)}/latest`);
  } catch (error) {
    if (error instanceof Error && error.message === '404') {
      return { found: false, sources: ['npm registry'] };
    }
    throw error;
  }

  const patch: PackageEvidencePatch = {
    found: true,
    latestVersion: latest.version,
    licenses: licenseOf(latest.license),
    sources: ['npm registry'],
  };

  // 注册时间：deps.dev 已提供版本历史；npm 全量文档只在拼写仿冒风险时补查，避免 2MB+ 响应超时。
  const closest = findClosestPopular(query.name, 'npm');
  if (closest && closest.distance > 0 && closest.distance <= 2) {
    try {
      const document = await fetchJson<NpmDocument>(`${REGISTRY_BASE}/${encodeURIComponent(query.name)}`, 5000);
      if (document.time?.created) patch.createdAt = document.time.created;
      if (latest.version && document.time?.[latest.version]) patch.latestPublishedAt = document.time[latest.version];
    } catch {
      /* 注册时间补查失败不影响存在性结论 */
    }
  }
  return patch;
}
