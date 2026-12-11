import { describe, expect, it, vi } from 'vitest';
import { unzipSync } from 'fflate';
import { buildContractZip } from '../src/core/ingest/download';
import { collectDependencies } from '../src/core/supply/manifests';
import { buildSupplyFindings } from '../src/core/supply/findings';
import { traeSoloCompiler } from '../src/core/compiler/traeSolo';
import { inspectContract } from '../src/core/compiler/quality';
import { aggregateBlastRadius } from '../src/core/graph/blastRadius';
import type { PackageEvidence } from '../src/core/types';
import { analyzeSample } from './helpers';

function evidence(partial: Partial<PackageEvidence> & Pick<PackageEvidence, 'packageName' | 'found'>): PackageEvidence {
  return {
    ecosystem: 'npm',
    vulnerabilities: [],
    licenses: [],
    risk: 'warning',
    reasons: [],
    sources: ['test'],
    fetchedAt: '2026-01-01T00:00:00.000Z',
    ...partial,
  };
}

describe('supply chain contract integration', () => {
  it('identical scan evidence produces byte-identical Markdown and ZIP across compile and export times', async () => {
    const { files, graph, audit } = analyzeSample('ghpages-hollow-launch');
    const input = { files, graph, findings: audit.findings, projectLabel: '本地工程', sourceKind: 'folder' as const };
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-01-20T00:00:00Z'));
      const first = traeSoloCompiler.compile({ ...input, generatedAt: new Date().toISOString() });
      const firstBytes = new Uint8Array(await buildContractZip(first.artifacts).arrayBuffer());
      vi.setSystemTime(new Date('2026-07-29T03:36:58Z'));
      const second = traeSoloCompiler.compile({ ...input, generatedAt: new Date().toISOString() });
      expect(second).toEqual(first);
      expect(new Uint8Array(await buildContractZip(second.artifacts).arrayBuffer())).toEqual(firstBytes);
    } finally {
      vi.useRealTimers();
    }
  });
  it('writes safe upgrade and ghost removal into TRAE spec plus SKILL artifact', async () => {
    const analysis = analyzeSample('ghpages-hollow-launch');
    const dependencies = collectDependencies(analysis.files);
    const findings = buildSupplyFindings(dependencies, {
      'npm:axios': evidence({
        packageName: 'axios',
        found: true,
        resolvedVersion: '0.21.1',
        latestVersion: '1.22.0',
        safeVersion: '0.21.2',
        licenses: ['MIT'],
        risk: 'blocker',
        reasons: ['1 个漏洞（最高 HIGH）'],
        vulnerabilities: [
          { id: 'CVE-2020-28168', summary: 'SSRF', severity: 'HIGH', fixed: '0.21.2' },
        ],
      }),
      'npm:ai-autopilot-sdk': evidence({
        packageName: 'ai-autopilot-sdk',
        found: false,
        risk: 'blocker',
        reasons: ['注册表不存在该包，疑似 AI 幻觉包'],
      }),
    });
    expect(findings.some((finding) => finding.ruleId === 'SUP-002')).toBe(true);
    expect(findings.some((finding) => finding.ruleId === 'SUP-001')).toBe(true);

    const contract = traeSoloCompiler.compile({
      projectLabel: '静态发布 · 部署崩坏与空壳',
      sourceKind: 'sample',
      generatedAt: '2026-01-01T00:00:00.000Z',
      findings,
      files: analysis.files,
      graph: analysis.graph,
      semantic: {
        model: 'test-model',
        nodeRoles: {},
        contractHints: ['在服务端复核价格'],
        skillMarkdown: '# 项目 Skill\n\n- 暖白纸面、1px 细线',
        generatedAt: '2026-01-01T00:00:00.000Z',
      },
    });
    const spec = contract.artifacts.find((artifact) => artifact.path === contract.specPath)?.content ?? '';
    const scope = aggregateBlastRadius(findings, analysis.graph, analysis.files);
    expect(inspectContract({ contract, files: analysis.files, selected: findings, findings, stale: false,
      expectedTargets: scope.targets.map(item => item.path), expectedFrozen: scope.frozen.map(item => item.path) }).ready).toBe(true);
    expect(spec).toContain('0.21.2');
    expect(spec).toContain('ai-autopilot-sdk');
    expect(spec).toContain('供应链修复指令');
    expect(spec).toContain('package.json');
    expect(spec).toContain('语义深诊结论');
    expect(contract.skillPath).toBe('.trae/skills/vibe-project-skill.md');
    expect(contract.artifacts.some((artifact) => artifact.path.includes('/skills/'))).toBe(true);

    const zip = buildContractZip(contract.artifacts);
    const files = Object.keys(unzipSync(new Uint8Array(await zip.arrayBuffer()))).sort();
    expect(files).toContain('.trae/specs/vibe-fix-spec.md');
    expect(files).toContain('.trae/rules/vibe-guard.md');
    expect(files).toContain('.trae/skills/vibe-project-skill.md');
  });
});
