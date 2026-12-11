import { describe, expect, it } from 'vitest';
import { analyzeSync } from '../src/core/analyze';
import { applyFixPreviews, buildFixPreview } from '../src/core/compiler/fixPreview';
import { buildTraePrompt, traeSoloCompiler } from '../src/core/compiler/traeSolo';
import { aggregateBlastRadius } from '../src/core/graph/blastRadius';
import { computeHealthSnapshot } from '../src/core/health/metrics';
import { verifyRepair } from '../src/core/health/verification';
import { fnv1a } from '../src/core/utils/hash';
import { loadSampleFiles, makeFiles } from './helpers';

describe('沙盒试修补丁引擎、冻结边界与 TRAE 执行指令', () => {
  it('覆盖 XSS-001 / XSS-004 / XSS-005 / XSS-007 / DEP-002 / DEP-004 / PY-003 / PY-004 / GO-002 确定性单行补丁', () => {
    const files = makeFiles([
      {
        path: 'src/view.tsx',
        content: [
          'export function View({ html }: { html: string }) {',
          '  window.parent.postMessage({ ok: true }, "*");',
          '  return <div><section dangerouslySetInnerHTML={{ __html: html }} /><a href="javascript:alert(1)">x</a><a href="https://example.com" target="_blank">go</a></div>;',
          '}',
        ].join('\n'),
      },
      {
        path: 'index.html',
        content: '<!doctype html><html lang="zh"><head><meta name="viewport" content="width=device-width,initial-scale=1"><script type="module" src="/src/main.tsx"></script></head><body></body></html>',
      },
      {
        path: 'src/cfg.ts',
        content: 'export const endpoint = process.env.API_URL;',
      },
      {
        path: 'ml/load.py',
        content: 'import yaml, torch, requests\na = yaml.load(raw)\nb = torch.load("m.pt")\nc = requests.get("https://a.com", verify=False)\n',
      },
      {
        path: 'net.go',
        content: 'package net\nvar c = tls.Config{InsecureSkipVerify: true}\n',
      },
    ]);

    const analysis = analyzeSync(files);
    const previews = analysis.audit.findings
      .map((finding) => buildFixPreview(finding, files))
      .filter((item): item is NonNullable<typeof item> => item !== null);
    const coveredRules = new Set(previews.map((item) => item.ruleId));

    expect(coveredRules.has('XSS-001')).toBe(true);
    expect(coveredRules.has('XSS-004')).toBe(true);
    expect(coveredRules.has('XSS-005')).toBe(true);
    expect(coveredRules.has('XSS-007')).toBe(true);
    expect(coveredRules.has('DEP-002')).toBe(true);
    expect(coveredRules.has('DEP-004')).toBe(true);
    expect(coveredRules.has('PY-003')).toBe(true);
    expect(coveredRules.has('PY-004')).toBe(true);
    expect(coveredRules.has('GO-002')).toBe(true);
  });

  it('严格遵守手术靶点白名单：拒绝修改冻结文件', () => {
    const files = makeFiles([
      { path: 'src/target.js', content: 'el.innerHTML = text;' },
      { path: 'src/frozen.js', content: 'other.innerHTML = text;' },
    ]);
    const analysis = analyzeSync(files);
    const previews = analysis.audit.findings
      .map((finding) => buildFixPreview(finding, files))
      .filter((item): item is NonNullable<typeof item> => item !== null);
    expect(previews.length).toBe(2);

    const applied = applyFixPreviews(files, previews, new Set(['src/target.js']));
    expect(applied.applied.length).toBe(1);
    expect(applied.applied[0].file).toBe('src/target.js');
    expect(applied.skipped.length).toBe(1);
    expect(applied.skipped[0].file).toBe('src/frozen.js');

    const patchedTarget = applied.files.find((file) => file.path === 'src/target.js');
    const untouchedFrozen = applied.files.find((file) => file.path === 'src/frozen.js');
    expect(patchedTarget?.content).toContain('.textContent');
    expect(untouchedFrozen?.content).toBe('other.innerHTML = text;');
  });

  it('端到端闭环：在真实样本 xss-coupling-lab 上沙盒试修并真实重扫，清除缺陷、零冻结改动、复检通过', () => {
    const files = loadSampleFiles('xss-coupling-lab');
    const before = analyzeSync(files);
    // 选取样本中可确定性修补的缺陷（DOM 注入、postMessage、noopener、javascript:）
    const patchableFindings = before.audit.findings.filter((finding) => buildFixPreview(finding, files) !== null);
    expect(patchableFindings.length).toBeGreaterThanOrEqual(4);

    const scope = aggregateBlastRadius(patchableFindings, before.graph, files);
    const targetPaths = new Set(scope.targets.map((item) => item.path));
    const beforeSnap = computeHealthSnapshot({
      label: 'xss-coupling-lab',
      files,
      graph: before.graph,
      findings: before.audit.findings,
      dependencies: before.dependencies,
    });
    const fileMap = new Map(files.map((file) => [file.path, file]));
    const frozenHashes = scope.frozen.map((item) => ({
      path: item.path,
      hash: fnv1a(fileMap.get(item.path)?.content ?? ''),
    }));

    const previews = patchableFindings
      .map((finding) => buildFixPreview(finding, files))
      .filter((item): item is NonNullable<typeof item> => item !== null);
    const patched = applyFixPreviews(files, previews, targetPaths);
    expect(patched.applied.length).toBe(previews.length);

    // 真实重扫修补后的源码
    const after = analyzeSync(patched.files);
    expect(after.parseErrors).toEqual([]);
    expect(after.audit.findings.length).toBeLessThan(before.audit.findings.length);

    const afterSnap = computeHealthSnapshot({
      label: 'xss-coupling-lab',
      files: patched.files,
      graph: after.graph,
      findings: after.audit.findings,
      dependencies: after.dependencies,
    });
    expect(afterSnap.readiness).toBeGreaterThanOrEqual(beforeSnap.readiness);

    const verification = verifyRepair({
      baselineFindings: patchableFindings,
      baselineProjectFindingIds: beforeSnap.findingIds,
      baselineFindingCount: beforeSnap.findings,
      baselinePaths: beforeSnap.filePaths,
      currentFindings: after.audit.findings,
      baselineFiles: files,
      currentFiles: patched.files,
      frozen: frozenHashes,
      baselinePreset: 'full',
      currentPreset: 'full',
      baselineReadiness: beforeSnap.readiness,
      currentReadiness: afterSnap.readiness,
      supplyEvidence: 'not-required',
      semanticEvidence: 'not-required',
    });
    expect(verification.status).toBe('pass');
    expect(verification.frozenChanges).toEqual([]);
    expect(verification.remainingIds).toEqual([]);
    expect(verification.resolvedIds.length).toBe(patchableFindings.length);
  });

  it('buildTraePrompt 同时生成工作区规范模式与自包含粘贴模式指令', () => {
    const files = loadSampleFiles('xss-coupling-lab');
    const analysis = analyzeSync(files);
    const selected = analysis.audit.findings.slice(0, 2);
    const scope = aggregateBlastRadius(selected, analysis.graph, files);
    const contract = traeSoloCompiler.compile({
      projectLabel: 'xss-coupling-lab',
      sourceKind: 'sample',
      generatedAt: '2026-12-11T00:00:00.000Z',
      findings: selected,
      files,
      graph: analysis.graph,
    });

    const workspacePrompt = buildTraePrompt(contract, scope, selected, 'workspace');
    expect(workspacePrompt).toContain(contract.contractId);
    expect(workspacePrompt).toContain('.trae/specs/vibe-fix-spec.md');
    expect(workspacePrompt).toContain('.trae/rules/vibe-guard.md');

    const standalonePrompt = buildTraePrompt(contract, scope, selected, 'standalone');
    expect(standalonePrompt).toContain(contract.contractId);
    expect(standalonePrompt).toContain('允许修改');
    expect(standalonePrompt).toContain('绝对冻结');
    expect(standalonePrompt).toContain(selected[0].ruleId);
  });
});
