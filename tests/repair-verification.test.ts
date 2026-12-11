import { describe, expect, it } from 'vitest';
import { verifyRepair } from '../src/core/health/verification';
import { fnv1a } from '../src/core/utils/hash';
import type { Finding, SourceFile } from '../src/core/types';

function file(path: string, content: string): SourceFile {
  return { path, content, bytes: content.length, language: 'ts' };
}

function finding(overrides: Partial<Finding> = {}): Finding {
  return {
    id: 'XSS-001:src/app.ts:4:1',
    ruleId: 'XSS-001',
    category: 'xss',
    cwe: 'CWE-79',
    severity: 'blocker',
    confidence: 'high',
    title: 'DOM 注入',
    detail: '不可信 HTML',
    file: 'src/app.ts',
    line: 4,
    column: 1,
    excerpt: 'node.innerHTML = input',
    suggestion: '改用 textContent',
    scope: { kind: 'file' },
    origin: 'static',
    ...overrides,
  };
}

function input(currentFindings: Finding[] = []) {
  const baseline = finding();
  return {
    baselineFindings: [baseline],
    currentFindings,
    baselineFiles: [file('src/app.ts', 'before'), file('src/frozen.ts', 'same')],
    currentFiles: [file('src/app.ts', 'after'), file('src/frozen.ts', 'same')],
    frozen: [{ path: 'src/frozen.ts', hash: fnv1a('same') }],
    baselinePreset: 'full',
    currentPreset: 'full',
    baselineReadiness: 64,
    currentReadiness: 90,
    supplyEvidence: 'not-required' as const,
    semanticEvidence: 'not-required' as const,
  };
}

describe('修复复检', () => {
  it('契约外的既有风险保留时只报告真正新增项', () => {
    const other = finding({ id: 'old', file: 'src/other.ts' });
    const added = finding({ id: 'new', file: 'src/new.ts' });
    const baselineProjectFindingIds = [finding().id, other.id];
    expect(verifyRepair({ ...input([other]), baselineProjectFindingIds }).status).toBe('pass');
    expect(verifyRepair({ ...input([other, added]), baselineProjectFindingIds }).newFindingIds).toEqual(['new']);
  });
  it('同文件内未勾选的既有命中不会冒充已修复目标的位置移动', () => {
    const duplicate = finding({ id: 'older-hit', line: 21 });
    const baselineProjectFindingIds = [finding().id, duplicate.id];
    const result = verifyRepair({ ...input([duplicate]), baselineProjectFindingIds });
    expect(result.status).toBe('pass');
    expect(result.moved).toHaveLength(0);
  });
  it('精确风险消失且冻结未变时，仅声明静态复检通过', () => {
    const result = verifyRepair(input([]));
    expect(result.status).toBe('pass');
    expect(result.resolvedIds).toEqual(['XSS-001:src/app.ts:4:1']);
    expect(result.reasons.join('\n')).toContain('静态复检');
  });

  it('行号移动但证据不变时识别为 moved，而不是新增风险', () => {
    const current = finding({ id: 'XSS-001:src/app.ts:12:1', line: 12 });
    const result = verifyRepair(input([current]));
    expect(result.status).toBe('fail');
    expect(result.moved).toEqual([{ beforeId: 'XSS-001:src/app.ts:4:1', afterId: current.id }]);
    expect(result.newFindingIds).toEqual([]);
  });

  it('同规则同文件但证据变化时保持保守失败', () => {
    const current = finding({ id: 'XSS-001:src/app.ts:8:1', line: 8, excerpt: 'node.innerHTML = otherInput' });
    const result = verifyRepair(input([current]));
    expect(result.status).toBe('fail');
    expect(result.remainingIds).toEqual(['XSS-001:src/app.ts:4:1']);
    expect(result.newFindingIds).toEqual([current.id]);
  });

  it('供应链离线时即使条目消失也无法判定', () => {
    const result = verifyRepair({ ...input([]), supplyEvidence: 'degraded' });
    expect(result.status).toBe('inconclusive');
    expect(result.reasons.join('\n')).toContain('供应链');
  });
  it('语义或供应链证据缺失的条目即使消失也不会标为已消除', () => {
    const baselineFindings = [finding({ origin: 'semantic' }), finding({ id: 'dep', origin: 'supply' })];
    const result = verifyRepair({ ...input([]), baselineFindings, supplyEvidence: 'degraded', semanticEvidence: 'pending' });
    expect(result.resolvedIds).toEqual([]);
    expect(result.pendingEvidenceIds).toEqual(baselineFindings.map(item => item.id).sort());
  });

  it('规则集变化不能制造通过', () => {
    const result = verifyRepair({ ...input([]), currentPreset: 'security' });
    expect(result.status).toBe('inconclusive');
  });

  it('冻结文件内容变化必须失败并给出路径', () => {
    const data = input([]);
    data.currentFiles[1] = file('src/frozen.ts', 'changed');
    const result = verifyRepair(data);
    expect(result.status).toBe('fail');
    expect(result.frozenChanges).toEqual([{ path: 'src/frozen.ts', reason: '内容已变化' }]);
  });
  it('跨出白名单新增文件时报告真实路径，旧快照不会推断新增', () => {
    const data = input();
    data.currentFiles.push(file('unexpected.ts', 'new'));
    expect(verifyRepair({ ...data, baselinePaths: data.baselineFiles.map(item => item.path) }).frozenChanges).toEqual([{ path: 'unexpected.ts', reason: '新增文件超出契约白名单' }]);
    expect(verifyRepair(data).frozenChanges).toHaveLength(0);
  });
  it('旧快照缺少未入选风险身份时，不把未知风险直接认定为新增', () => {
    const data = input([finding({ id: 'unknown', file: 'other.ts' })]);
    const result = verifyRepair({ ...data, baselineFindingCount: 4 });
    expect(result.status).toBe('inconclusive');
    expect(result.newFindingIds).toHaveLength(0);
  });
});
