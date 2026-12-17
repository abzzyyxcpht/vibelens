import { describe, expect, it } from 'vitest';
import { containsEmoji } from '../src/core/audit/helpers';
import { buildHealthPassport, computeHealthSnapshot } from '../src/core/health/metrics';
import { buildSarifReport, renderCiBadgeSnippet, renderSarifJson } from '../src/core/health/sarif';
import type { Finding } from '../src/core/types';
import { fnv1a } from '../src/core/utils/hash';
import { analyzeSample } from './helpers';

function makeSyntheticFinding(overrides: Partial<Finding> = {}): Finding {
  return {
    id: 'SYN-001:src/app.ts:1:1',
    ruleId: 'SYN-001',
    category: 'logic',
    cwe: 'CWE-284',
    severity: 'warning',
    confidence: 'high',
    title: '合成审计规则',
    detail: '合成规则详情说明',
    file: 'src/app.ts',
    line: 10,
    column: 3,
    excerpt: 'const x = 1;',
    suggestion: '按最小权限收口逻辑。',
    scope: { kind: 'file' },
    origin: 'static',
    ...overrides,
  };
}

describe('SARIF 2.1.0 security export', () => {
  it.each(['saas-ops-console', 'ai-research-backend'] as const)(
    'exports valid, deterministic, secret-safe SARIF 2.1.0 for %s',
    (sampleId) => {
      const analysis = analyzeSample(sampleId);
      const findings = analysis.audit.findings;
      expect(findings.length).toBeGreaterThan(0);

      const firstJson = renderSarifJson({ label: sampleId, findings });
      const secondJson = renderSarifJson({ label: sampleId, findings: [...findings].reverse() });

      // Determinism: byte-for-byte identical across runs and input orderings
      expect(firstJson).toBe(secondJson);

      // Valid JSON round-trip
      const parsed = JSON.parse(firstJson) as ReturnType<typeof buildSarifReport>;
      const built = buildSarifReport({ label: sampleId, findings });
      expect(parsed).toEqual(built);

      // Top-level OASIS SARIF 2.1.0 envelope
      expect(parsed.$schema).toBe('https://json.schemastore.org/sarif-2.1.0.json');
      expect(parsed.version).toBe('2.1.0');
      expect(parsed.runs).toHaveLength(1);

      const [run] = parsed.runs;
      expect(run.tool.driver.name).toBe('VibeLens');
      expect(run.tool.driver.fullName).toBe('码镜 VibeLens Layer 0');
      expect(run.tool.driver.version).toBe('1.0.0-rc.1');
      expect(run.tool.driver.informationUri).toBe('https://github.com/abzzyyxcpht/vibelens');

      // Rules: deduplicated, sorted by id, with CWE & category tags
      const ruleIds = run.tool.driver.rules.map((rule) => rule.id);
      const uniqueRuleIds = [...new Set(findings.map((finding) => finding.ruleId))].sort((a, b) =>
        a < b ? -1 : a > b ? 1 : 0,
      );
      expect(ruleIds).toEqual(uniqueRuleIds);

      for (const rule of run.tool.driver.rules) {
        expect(rule.name.length).toBeGreaterThan(0);
        expect(rule.shortDescription.text.length).toBeGreaterThan(0);
        expect(rule.fullDescription.text.length).toBeGreaterThan(0);
        expect(rule.help.text.length).toBeGreaterThan(0);
        expect(rule.properties.tags).toContain(rule.properties.cwe);
        expect(rule.properties.tags).toContain(rule.properties.category);
        expect(rule.properties.tags.some((tag) => /^CWE-\d+$/i.test(tag))).toBe(true);
      }

      // Results: match finding count, sorted deterministically, severity mapped accurately
      expect(run.results).toHaveLength(findings.length);
      const hasError = run.results.some((result) => result.level === 'error');
      const hasWarning = run.results.some((result) => result.level === 'warning');
      expect(hasError).toBe(true);
      expect(hasWarning).toBe(true);

      const byId = new Map(findings.map((finding) => [finding.id, finding]));
      for (const result of run.results) {
        const source = byId.get(result.properties.findingId);
        expect(source).toBeDefined();
        if (!source) continue;

        const expectedLevel =
          source.origin === 'semantic'
            ? 'note'
            : source.severity === 'blocker'
              ? 'error'
              : source.severity === 'warning'
                ? 'warning'
                : 'note';
        expect(result.level).toBe(expectedLevel);
        expect(result.ruleId).toBe(source.ruleId);
        expect(result.locations).toHaveLength(1);
        expect(result.locations[0].physicalLocation.artifactLocation.uri).toBe(source.file);
        expect(result.locations[0].physicalLocation.region.startLine).toBeGreaterThanOrEqual(1);
        expect(result.locations[0].physicalLocation.region.startColumn).toBeGreaterThanOrEqual(1);
        expect(result.partialFingerprints.primaryLocationLineHash).toBe(
          fnv1a(`${source.ruleId}|${source.file}|${source.line}|${source.cwe}`),
        );
      }

      // Security invariant: zero raw scope.literal secret values may leak into serialized SARIF
      const secretLiterals = findings
        .map((finding) => finding.scope.literal)
        .filter((literal): literal is string => typeof literal === 'string' && literal.length > 0);
      expect(secretLiterals.length).toBeGreaterThan(0);
      for (const secret of secretLiterals) {
        expect(firstJson).not.toContain(secret);
      }
    },
  );

  it('marks semantic findings as note with origin metadata, maps missing to note, clamps coordinates, and scrubs leaked literals', () => {
    const rawSecret = 'vibelens_synthetic_leak_guard_token_9876543210';
    const findings: Finding[] = [
      makeSyntheticFinding({
        id: 'SEM-001:src/auth.ts:12:1',
        ruleId: 'SEM-001',
        origin: 'semantic',
        severity: 'blocker',
        category: 'logic',
        cwe: 'CWE-862',
        file: 'src/auth.ts',
        line: 12,
        column: 4,
      }),
      makeSyntheticFinding({
        id: 'MISS-001:src/meta.ts:0:1',
        ruleId: 'MISS-001',
        origin: 'static',
        severity: 'missing',
        category: 'deploy',
        cwe: 'CWE-1059',
        file: 'src/meta.ts',
        line: 0,
        column: 0,
      }),
      makeSyntheticFinding({
        id: 'SEC-LEAK:src/env.ts:5:1',
        ruleId: 'SEC-001',
        origin: 'static',
        severity: 'blocker',
        category: 'secret',
        cwe: 'CWE-798',
        file: 'src/env.ts',
        line: 5,
        column: 2,
        title: `凭证泄露 ${rawSecret}`,
        detail: `发现明文凭证 ${rawSecret} 暴露在客户端。`,
        suggestion: `请轮换 ${rawSecret} 并改用服务端环境变量。`,
        scope: { kind: 'literal', literal: rawSecret },
      }),
    ];

    const json = renderSarifJson({ label: 'custom-project', findings, version: '0.9.0' });
    expect(json).not.toContain(rawSecret);

    const report = JSON.parse(json) as ReturnType<typeof buildSarifReport>;
    const [run] = report.runs;
    expect(run.tool.driver.version).toBe('0.9.0');

    const semantic = run.results.find((item) => item.ruleId === 'SEM-001');
    expect(semantic?.level).toBe('note');
    expect(semantic?.properties.origin).toBe('semantic');

    const missing = run.results.find((item) => item.ruleId === 'MISS-001');
    expect(missing?.level).toBe('note');
    expect(missing?.locations[0].physicalLocation.region).toEqual({ startLine: 1, startColumn: 1 });

    const secretResult = run.results.find((item) => item.ruleId === 'SEC-001');
    expect(secretResult?.level).toBe('error');
    expect(secretResult?.message.text).not.toContain(rawSecret);
    expect(secretResult?.message.text).toContain('vibe****3210');
  });

  it('encodes artifact URIs for spaces and reserved characters and exports an empty project cleanly', () => {
    const finding = makeSyntheticFinding({
      id: 'SYN-002:src/my dir/a#b?.ts:3:1',
      file: 'src/my dir/a#b?.ts',
      line: 3,
    });
    const report = buildSarifReport({ label: 'uri-check', findings: [finding] });
    expect(report.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri).toBe(
      'src/my%20dir/a%23b%3F.ts',
    );

    const emptyJson = renderSarifJson({ label: 'empty-project', findings: [] });
    const emptyReport = JSON.parse(emptyJson) as ReturnType<typeof buildSarifReport>;
    expect(emptyReport.version).toBe('2.1.0');
    expect(emptyReport.runs[0].tool.driver.rules).toEqual([]);
    expect(emptyReport.runs[0].results).toEqual([]);
    expect(emptyJson).toBe(renderSarifJson({ label: 'empty-project', findings: [] }));
  });

  it('renders a clean Markdown CI badge snippet for HealthPassport without emojis', () => {
    const analysis = analyzeSample('saas-ops-console');
    const snapshot = computeHealthSnapshot({
      label: 'saas-ops-console',
      files: analysis.files,
      graph: analysis.graph,
      findings: analysis.audit.findings,
      dependencies: analysis.dependencies,
      supplyDegraded: false,
      preset: 'full',
    });
    const passport = buildHealthPassport(snapshot);
    const snippet = renderCiBadgeSnippet(passport);

    expect(snippet).toContain('https://img.shields.io/badge/VibeLens-');
    expect(snippet).toContain('SARIF 2.1.0');
    expect(snippet).toContain(`${passport.readiness} / 100`);
    expect(snippet).toContain(passport.fingerprint);
    expect(containsEmoji(snippet)).toBe(false);
  });
});
