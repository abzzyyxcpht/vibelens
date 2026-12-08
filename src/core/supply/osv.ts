import type { PackageEvidencePatch, PackageQuery, VulnerabilityRecord, VulnerabilitySeverity } from '../types';
import { cleanVersion } from './manifests';

const OSV_QUERY_URL = 'https://api.osv.dev/v1/querybatch';
const OSV_VULN_URL = 'https://api.osv.dev/v1/vulns';
const REQUEST_TIMEOUT_MS = 8000;
const MAX_DETAILS = 80;
const DETAIL_CONCURRENCY = 6;

interface OsvVulnerabilityRef {
  id: string;
  modified?: string;
}

interface OsvBatchResponse {
  results?: { vulns?: OsvVulnerabilityRef[] }[];
}

interface OsvSeverity {
  type?: string;
  score?: string;
}

interface OsvAffected {
  package?: { name?: string; ecosystem?: string };
  ranges?: { type?: string; events?: { introduced?: string; fixed?: string }[] }[];
  versions?: string[];
}

interface OsvVulnerabilityDetail {
  id: string;
  summary?: string;
  details?: string;
  aliases?: string[];
  severity?: OsvSeverity[];
  database_specific?: { severity?: string; cwe_ids?: string[]; source?: string };
  affected?: OsvAffected[];
  references?: { url?: string }[];
}

export function compareVersions(left: string, right: string): number {
  const parse = (value: string): number[] =>
    value
      .replace(/^v/i, '')
      .split(/[.+-]/)
      .map((part) => Number.parseInt(part.replace(/\D/g, ''), 10) || 0);
  const a = parse(left);
  const b = parse(right);
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    const delta = (a[index] ?? 0) - (b[index] ?? 0);
    if (delta !== 0) return delta;
  }
  return 0;
}

function severityFromVector(vector: string): VulnerabilitySeverity | null {
  if (!/^CVSS:3\.[01]\//.test(vector)) return null;
  const metrics = new Map<string, string>();
  for (const part of vector.split('/').slice(1)) {
    const [key, value] = part.split(':');
    if (key && value) metrics.set(key, value);
  }
  const av = { N: 0.85, A: 0.62, L: 0.55, P: 0.2 }[metrics.get('AV') ?? ''] ?? 0;
  const ac = { L: 0.77, H: 0.44 }[metrics.get('AC') ?? ''] ?? 0;
  const ui = { N: 0.85, R: 0.62 }[metrics.get('UI') ?? ''] ?? 0;
  const scopeChanged = metrics.get('S') === 'C';
  const pr = scopeChanged
    ? { N: 0.85, L: 0.68, H: 0.5 }[metrics.get('PR') ?? ''] ?? 0
    : { N: 0.85, L: 0.62, H: 0.27 }[metrics.get('PR') ?? ''] ?? 0;
  const cia = { H: 0.56, L: 0.22, N: 0 }[metrics.get('C') ?? ''] ?? 0;
  const integrity = { H: 0.56, L: 0.22, N: 0 }[metrics.get('I') ?? ''] ?? 0;
  const availability = { H: 0.56, L: 0.22, N: 0 }[metrics.get('A') ?? ''] ?? 0;
  if (!av || !ac || !pr || !ui) return null;
  const iss = 1 - (1 - cia) * (1 - integrity) * (1 - availability);
  const impact = scopeChanged ? 7.52 * (iss - 0.029) - 3.25 * Math.pow(iss - 0.02, 15) : 6.42 * iss;
  const exploitability = 8.22 * av * ac * pr * ui;
  const base = impact <= 0 ? 0 : scopeChanged ? Math.min(10, 1.08 * (impact + exploitability)) : Math.min(10, impact + exploitability);
  const rounded = Math.ceil(base * 10) / 10;
  if (rounded >= 9) return 'CRITICAL';
  if (rounded >= 7) return 'HIGH';
  if (rounded >= 4) return 'MODERATE';
  return 'LOW';
}

export function normalizeSeverity(detail: OsvVulnerabilityDetail): VulnerabilitySeverity {
  const databaseSeverity = detail.database_specific?.severity?.toUpperCase();
  const mapped: Record<string, VulnerabilitySeverity> = {
    CRITICAL: 'CRITICAL',
    HIGH: 'HIGH',
    MODERATE: 'MODERATE',
    MEDIUM: 'MODERATE',
    LOW: 'LOW',
  };
  if (databaseSeverity && mapped[databaseSeverity]) return mapped[databaseSeverity];
  for (const severity of detail.severity ?? []) {
    if (!severity.score) continue;
    const fromVector = severityFromVector(severity.score);
    if (fromVector) return fromVector;
  }
  return 'UNKNOWN';
}

function fixedVersionFor(detail: OsvVulnerabilityDetail, query: PackageQuery): string | undefined {
  let best: string | undefined;
  for (const affected of detail.affected ?? []) {
    const affectedName = affected.package?.name;
    if (affectedName && affectedName !== query.name) continue;
    for (const range of affected.ranges ?? []) {
      for (const event of range.events ?? []) {
        if (!event.fixed) continue;
        if (!best || compareVersions(event.fixed, best) > 0) best = event.fixed;
      }
    }
  }
  return best;
}

export function normalizeOsvVulnerability(
  detail: OsvVulnerabilityDetail,
  query: PackageQuery,
): VulnerabilityRecord {
  return {
    id: detail.id,
    summary: detail.summary ?? detail.details?.split('\n')[0]?.slice(0, 180) ?? detail.id,
    severity: normalizeSeverity(detail),
    url: `https://osv.dev/vulnerability/${detail.id}`,
    fixed: fixedVersionFor(detail, query),
    aliases: detail.aliases?.slice(0, 6),
  };
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`OSV HTTP ${response.status}`);
  return (await response.json()) as T;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

/** OSV 批量定位 + 详情拉取，输出每个包的漏洞与最小安全版本。 */
export async function queryOsvBatch(queries: PackageQuery[]): Promise<Map<string, PackageEvidencePatch>> {
  const patches = new Map<string, PackageEvidencePatch>();
  if (queries.length === 0) return patches;

  const batch = await fetchJson<OsvBatchResponse>(OSV_QUERY_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      queries: queries.map((query) => ({
        package: { name: query.name, ecosystem: query.ecosystem },
        ...(cleanVersion(query.version) ? { version: cleanVersion(query.version) } : {}),
      })),
    }),
  });

  const byKey = new Map<string, PackageQuery>();
  queries.forEach((query) => byKey.set(`${query.ecosystem}:${query.name}`, query));
  const uniqueIds = new Set<string>();
  queries.forEach((query, index) => {
    const result = batch.results?.[index];
    const vulnIds = (result?.vulns ?? []).map((item) => item.id).filter(Boolean);
    for (const id of vulnIds.slice(0, 40)) uniqueIds.add(id);
    const key = `${query.ecosystem}:${query.name}`;
    const patch = patches.get(key) ?? { sources: ['osv.dev'] };
    patch.vulnerabilities = patch.vulnerabilities ?? [];
    patches.set(key, patch);
  });

  const ids = [...uniqueIds].slice(0, MAX_DETAILS);
  const details = await mapWithConcurrency(ids, DETAIL_CONCURRENCY, async (id) => {
    try {
      return await fetchJson<OsvVulnerabilityDetail>(`${OSV_VULN_URL}/${encodeURIComponent(id)}`);
    } catch {
      return { id, summary: `OSV 漏洞 ${id}（详情拉取失败）` } as OsvVulnerabilityDetail;
    }
  });
  const detailById = new Map(details.map((detail) => [detail.id, detail]));

  queries.forEach((query, index) => {
    const result = batch.results?.[index];
    const key = `${query.ecosystem}:${query.name}`;
    const patch = patches.get(key) ?? { sources: ['osv.dev'] };
    const vulnerabilities: VulnerabilityRecord[] = [];
    for (const ref of result?.vulns ?? []) {
      const detail = detailById.get(ref.id);
      if (!detail) continue;
      // 只保留真正影响该包名的记录
      const affectsPackage = (detail.affected ?? []).some(
        (affected) => !affected.package?.name || affected.package.name === query.name,
      );
      if (!affectsPackage && detail.affected && detail.affected.length > 0) continue;
      vulnerabilities.push(normalizeOsvVulnerability(detail, query));
    }
    patch.vulnerabilities = vulnerabilities.sort((a, b) => a.id.localeCompare(b.id));
    patches.set(key, patch);
  });

  return patches;
}
