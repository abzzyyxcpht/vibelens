import { afterEach, describe, expect, it, vi } from 'vitest';
import { collectDependencies, cleanVersion } from '../src/core/supply/manifests';
import { clearMemoryCache } from '../src/core/supply/cache';
import { lookupDepsDev } from '../src/core/supply/depsdev';
import { normalizeOsvVulnerability, normalizeSeverity, compareVersions } from '../src/core/supply/osv';
import { scanSupplyChain } from '../src/core/supply/scan';
import { findClosestPopular, levenshtein, packageAgeDays } from '../src/core/supply/similarity';
import { analyzeSample } from './helpers';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('supply chain normalization', () => {
  it('detects hallucinated and vulnerable dependencies from real sample manifests', () => {
    const analysis = analyzeSample('ghpages-hollow-launch');
    const dependencies = collectDependencies(analysis.files);
    const axios = dependencies.find((item) => item.name === 'axios');
    const ghost = dependencies.find((item) => item.name === 'ai-autopilot-sdk');
    expect(axios?.version).toBe('0.21.1');
    expect(axios?.ecosystem).toBe('npm');
    expect(ghost?.version).toBe('1.2.0');
    expect(cleanVersion('^0.21.1')).toBe('0.21.1');
    expect(cleanVersion('>=2.19.0')).toBe('2.19.0');
    expect(cleanVersion('*')).toBeUndefined();
  });

  it('parses requirements.txt and pyproject.toml', () => {
    const sample = analyzeSample('saas-ops-console');
    const requirements = collectDependencies(sample.files).find((item) => item.name === 'requests');
    expect(requirements?.ecosystem).toBe('PyPI');
    expect(requirements?.version).toBe('==2.19.0');
    expect(requirements?.manifestPath).toBe('scripts/requirements.txt');

    const dependencies = collectDependencies([
      {
        path: 'pyproject.toml',
        content: '[project]\ndependencies = [\n  "requests==2.19.0",\n  "fastapi>=0.110.0",\n]\n',
        bytes: 80,
        language: 'other',
      },
    ]);
    expect(dependencies.map((item) => item.name)).toEqual(['requests', 'fastapi']);
    expect(dependencies[0].ecosystem).toBe('PyPI');
  });

  it('computes Levenshtein distance and closest popular package', () => {
    expect(levenshtein('axios', 'axois')).toBe(2);
    expect(findClosestPopular('axois', 'npm')?.name).toBe('axios');
    expect(findClosestPopular('react', 'npm')?.distance).toBe(0);
    expect(packageAgeDays('2026-01-01T00:00:00.000Z', Date.parse('2026-01-20T00:00:00.000Z'))).toBe(19);
  });

  it('normalizes OSV severity, fixed version and aliases', () => {
    const vectorDetail = {
      id: 'GHSA-test',
      summary: 'Test vulnerability',
      severity: [{ type: 'CVSS_V3', score: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H' }],
      database_specific: {},
      affected: [
        {
          package: { name: 'axios', ecosystem: 'npm' },
          ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }, { fixed: '0.21.2' }] }],
        },
      ],
    };
    expect(normalizeSeverity(vectorDetail)).toBe('CRITICAL');
    const record = normalizeOsvVulnerability(vectorDetail, { name: 'axios', ecosystem: 'npm', version: '0.21.1' });
    expect(record.fixed).toBe('0.21.2');
    expect(record.severity).toBe('CRITICAL');
    expect(compareVersions('1.10.0', '1.9.0')).toBeGreaterThan(0);
  });

  it('normalizes deps.dev package, license and scorecard responses', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/versions/0.21.1')) {
        return new Response(
          JSON.stringify({
            versionKey: { system: 'NPM', name: 'axios', version: '0.21.1' },
            publishedAt: '2020-12-22T04:20:06Z',
            licenses: ['MIT'],
            relatedProjects: [{ projectKey: { id: 'github.com/axios/axios' } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/projects/')) {
        return new Response(JSON.stringify({ scorecard: { overallScore: 7.7 } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/systems/npm/packages/axios')) {
        return new Response(
          JSON.stringify({
            versions: [
              { versionKey: { version: '0.21.1' }, publishedAt: '2020-12-22T04:20:06Z' },
              { versionKey: { version: '1.0.0' }, publishedAt: '2024-01-01T00:00:00Z', isDefault: true },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      throw new Error(`unexpected URL ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const patch = await lookupDepsDev({ name: 'axios', ecosystem: 'npm', version: '^0.21.1' });
    expect(patch.found).toBe(true);
    expect(patch.resolvedVersion).toBe('0.21.1');
    expect(patch.latestVersion).toBe('1.0.0');
    expect(patch.licenses).toEqual(['MIT']);
    expect(patch.scorecard).toBe(7.7);
    expect(patch.createdAt).toBe('2020-12-22T04:20:06Z');
  });

  it('falls back to curated offline evidence without throwing', async () => {
    clearMemoryCache();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('network offline');
      }),
    );
    const result = await scanSupplyChain([{ name: 'axios', ecosystem: 'npm', version: '0.21.1' }]);
    expect(result.degraded).toBe(true);
    expect(result.errors.length).toBeGreaterThan(0);
    const evidence = result.evidence['npm:axios'];
    expect(evidence.found).toBe(true);
    expect(evidence.degraded).toBe(true);
    expect(evidence.vulnerabilities.some((vuln) => vuln.id === 'CVE-2020-28168')).toBe(true);
  });
});
