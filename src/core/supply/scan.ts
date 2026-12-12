import { ensureProvidersRegistered } from '../providers/registrySetup';
import { supplyChainRegistry } from '../registry';
import type { PackageEvidence, PackageEvidencePatch, PackageQuery, SupplyScanResult } from '../types';
import { readSupplyCache, writeSupplyCache } from './cache';
import { cleanVersion, dependencyKey } from './manifests';
import { offlineSeedPatch } from './offlineSeed';
import { compareVersions } from './osv';
import { findClosestPopular, packageAgeDays } from './similarity';

const MAX_PACKAGES = 48;
const CONCURRENCY = 6;

function severityRank(severity: string): number {
  return { CRITICAL: 0, HIGH: 1, MODERATE: 2, LOW: 3, UNKNOWN: 4 }[severity] ?? 4;
}

function isGplLicense(license: string): boolean {
  return /^(A?GPL)/i.test(license.trim()) && !/^LGPL/i.test(license.trim());
}

function mergePatch(target: PackageEvidencePatch, patch: PackageEvidencePatch): void {
  if (patch.found === true) target.found = true;
  else if (patch.found === false && target.found !== true) target.found = false;
  if (patch.latestVersion) target.latestVersion = patch.latestVersion;
  if (patch.resolvedVersion) target.resolvedVersion = patch.resolvedVersion;
  if (patch.deprecated) target.deprecated = patch.deprecated;
  if (patch.createdAt) target.createdAt = patch.createdAt;
  if (patch.latestPublishedAt) target.latestPublishedAt = patch.latestPublishedAt;
  if (typeof patch.scorecard === 'number') target.scorecard = patch.scorecard;
  if (patch.licenses && patch.licenses.length > 0) {
    target.licenses = [...new Set([...(target.licenses ?? []), ...patch.licenses])];
  }
  if (patch.vulnerabilities) {
    const byId = new Map((target.vulnerabilities ?? []).map((item) => [item.id, item]));
    for (const item of patch.vulnerabilities) byId.set(item.id, item);
    target.vulnerabilities = [...byId.values()];
  }
  if (patch.sources) target.sources = [...new Set([...(target.sources ?? []), ...patch.sources])];
  if (patch.error) target.error = target.error ? `${target.error}; ${patch.error}` : patch.error;
}

function buildEvidence(query: PackageQuery, patch: PackageEvidencePatch, degraded: boolean): PackageEvidence {
  const hasData = Boolean(
    patch.found !== undefined ||
      (patch.sources && patch.sources.length > 0) ||
      (patch.vulnerabilities && patch.vulnerabilities.length > 0),
  );
  const confirmedNotFound = patch.found === false && !patch.error && !degraded;
  const vulnerabilities = [...(patch.vulnerabilities ?? [])].sort(
    (a, b) => severityRank(a.severity) - severityRank(b.severity) || a.id.localeCompare(b.id),
  );
  const licenses = [...new Set(patch.licenses ?? [])].sort();
  const ageDays = packageAgeDays(patch.createdAt);
  const closest = findClosestPopular(query.name, query.ecosystem);
  const distance = closest?.distance;
  const safeVersion = vulnerabilities
    .map((item) => item.fixed)
    .filter((value): value is string => Boolean(value))
    .sort(compareVersions)
    .at(-1);
  const reasons: string[] = [];
  const riskLevels: string[] = [];

  if (confirmedNotFound) {
    reasons.push('注册表不存在该包，疑似 AI 幻觉包');
    riskLevels.push('blocker');
  }
  if (vulnerabilities.length > 0) {
    const max = vulnerabilities[0]?.severity ?? 'UNKNOWN';
    reasons.push(`${vulnerabilities.length} 个漏洞（最高 ${max}）`);
    riskLevels.push(max === 'CRITICAL' || max === 'HIGH' ? 'blocker' : 'warning');
  }
  if (licenses.some(isGplLicense)) {
    reasons.push(`GPL / AGPL 商业传染风险：${licenses.join(', ')}`);
    riskLevels.push('blocker');
  }
  if (ageDays !== undefined && ageDays < 30) {
    reasons.push(`包注册仅 ${ageDays} 天，存在突击抢注风险`);
    riskLevels.push(distance !== undefined && distance <= 2 ? 'blocker' : 'warning');
  }
  if (patch.found === true && distance !== undefined && distance > 0 && distance <= 2) {
    reasons.push(`与热门包 ${closest?.name} 编辑距离 ${distance}，疑似拼写仿冒`);
    riskLevels.push('warning');
  }
  if (typeof patch.scorecard === 'number' && patch.scorecard < 5) {
    reasons.push(`OpenSSF Scorecard ${patch.scorecard.toFixed(1)}，维护成熟度偏低`);
    riskLevels.push('warning');
  }
  if (degraded && !confirmedNotFound) {
    reasons.push('网络不可用，使用缓存 / 离线兜底');
  }
  if (!hasData) {
    reasons.push('未完成在线核验，保持只读外部节点');
  }

  const risk: PackageEvidence['risk'] = confirmedNotFound
    ? 'blocker'
    : riskLevels.includes('blocker')
      ? 'blocker'
      : riskLevels.includes('warning')
        ? 'warning'
        : hasData && !degraded
          ? 'ok'
          : 'unknown';

  return {
    packageName: query.name,
    ecosystem: query.ecosystem,
    requestedVersion: query.version,
    found: confirmedNotFound ? false : patch.found !== false,
    latestVersion: patch.latestVersion,
    resolvedVersion: patch.resolvedVersion ?? cleanVersion(query.version),
    safeVersion,
    deprecated: patch.deprecated,
    vulnerabilities,
    licenses,
    scorecard: patch.scorecard,
    createdAt: patch.createdAt,
    latestPublishedAt: patch.latestPublishedAt,
    ageDays,
    closestPopular: closest?.name,
    distance,
    risk,
    reasons,
    sources: [...new Set(patch.sources ?? [])],
    fetchedAt: new Date().toISOString(),
    degraded,
    error: patch.error,
  };
}

async function mapWithConcurrency<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      results[index] = await worker(items[index]);
    }
  });
  await Promise.all(runners);
  return results;
}

/** 供应链扫描：缓存优先、批量 OSV、单包 deps/npm、6 并发、超时与离线兜底。 */
export async function scanSupplyChain(queries: PackageQuery[]): Promise<SupplyScanResult> {
  ensureProvidersRegistered();
  const unique = new Map<string, PackageQuery>();
  for (const query of [...queries].sort((a, b) => a.name.localeCompare(b.name))) {
    unique.set(dependencyKey(query.ecosystem, query.name), query);
  }
  const limited = [...unique.values()].slice(0, MAX_PACKAGES);
  const errors: string[] = [];
  if (unique.size > limited.length) errors.push(`依赖数超过 ${MAX_PACKAGES}，仅扫描前 ${MAX_PACKAGES} 个`);

  const evidence: Record<string, PackageEvidence> = {};
  const missing: PackageQuery[] = [];
  let cached = 0;

  for (const query of limited) {
    const cachedEvidence = await readSupplyCache(query);
    if (cachedEvidence) {
      evidence[dependencyKey(query.ecosystem, query.name)] = cachedEvidence;
      cached += 1;
    } else {
      missing.push(query);
    }
  }

  let network = 0;
  let degraded = false;
  const pendingWrites: Promise<void>[] = [];

  if (missing.length > 0) {
    const patches = new Map<string, PackageEvidencePatch>();
    // A single-file review uses the evidence cache and bundled offline seed.
    const providers = import.meta.env?.MODE === 'standalone' ? [] : supplyChainRegistry.list();

    for (const provider of providers) {
      const supported = missing.filter((query) => provider.supports(query));
      if (supported.length === 0) continue;
      try {
        if (provider.lookupBatch && supported.length > 1) {
          network += 1;
          const batchPatches = await provider.lookupBatch(supported);
          for (const [key, patch] of batchPatches) {
            const current = patches.get(key) ?? {};
            mergePatch(current, patch);
            patches.set(key, current);
          }
          continue;
        }
        const results = await mapWithConcurrency(supported, CONCURRENCY, async (query) => {
          network += 1;
          try {
            return { query, patch: await provider.lookupPackage(query) };
          } catch (error) {
            const message = error instanceof Error ? error.message : '未知错误';
            errors.push(`${provider.id} ${query.name}: ${message}`);
            degraded = true;
            return { query, patch: { sources: [provider.id], error: message } as PackageEvidencePatch };
          }
        });
        for (const { query, patch } of results) {
          const key = dependencyKey(query.ecosystem, query.name);
          const current = patches.get(key) ?? {};
          mergePatch(current, patch);
          patches.set(key, current);
        }
      } catch (error) {
        degraded = true;
        errors.push(`${provider.id}: ${error instanceof Error ? error.message : '批量查询失败'}`);
      }
    }

    for (const query of missing) {
      const key = dependencyKey(query.ecosystem, query.name);
      const patch = patches.get(key) ?? {};
      const seed =
        !patch.sources?.length || (patch.error && !patch.vulnerabilities?.length)
          ? offlineSeedPatch(query)
          : undefined;
      const merged = seed ? { ...seed } : {};
      mergePatch(merged, patch);
      const degradedForPackage = Boolean(patch.error) || !patch.sources?.length;
      const built = buildEvidence(query, merged, degradedForPackage);
      evidence[key] = built;
      if (!built.degraded && built.sources.length > 0) {
        pendingWrites.push(writeSupplyCache(query, built));
      }
      if (built.degraded) degraded = true;
    }
  }

  await Promise.all(pendingWrites);

  return {
    evidence,
    degraded,
    cached,
    network,
    errors: [...new Set(errors)].slice(0, 8),
    scannedAt: new Date().toISOString(),
  };
}
