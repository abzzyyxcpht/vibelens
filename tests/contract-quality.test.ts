import { describe, expect, it } from 'vitest';
import { inspectContract, readContractScope } from '../src/core/compiler/quality';
import { traeSoloCompiler } from '../src/core/compiler/traeSolo';
import { aggregateBlastRadius } from '../src/core/graph/blastRadius';
import { analyzeSample } from './helpers';

function fixture() {
  const {
    files,
    graph,
    audit: { findings },
  } = analyzeSample('ghpages-hollow-launch');
  const selected = [findings[0]];
  const scope = aggregateBlastRadius(selected, graph, files);
  const contract = traeSoloCompiler.compile({
    files,
    graph,
    findings: selected,
    sourceKind: 'sample',
    projectLabel: '测试项目',
    generatedAt: '',
  });
  return {
    contract,
    selected,
    findings,
    files,
    stale: false,
    expectedTargets: scope.targets.map((item) => item.path),
    expectedFrozen: scope.frozen.map((item) => item.path),
  };
}

describe('导出前契约检查', () => {
  it('按实际编译产物检查，无关阻断仅作提醒，旧会话仍能读取边界', () => {
    const data = fixture();
    expect(inspectContract({ ...data, expectedTargets: undefined }).ready).toBe(true);
    expect(readContractScope(data.contract).targets.sort()).toEqual(data.expectedTargets.sort());
    expect(inspectContract(data).checks.find((item) => item.id === 'other')?.status).toBe('notice');
  });
  it('拒绝过期契约、项目中消失的靶点或冻结清单不一致', () => {
    const data = fixture();
    expect(inspectContract({ ...data, stale: true }).ready).toBe(false);
    expect(inspectContract({ ...data, files: [] }).ready).toBe(false);
    expect(
      inspectContract({ ...data, expectedFrozen: [...data.expectedFrozen, 'unrecorded.ts'] }).ready,
    ).toBe(false);
  });
  it('发现允许与冻结范围冲突、验收缺失、产物缺失', () => {
    const data = fixture();
    const guard = data.contract.artifacts.find((item) => item.path === data.contract.rulesPath)!;
    guard.content = guard.content.replace('格式化：', '格式化：\n  - `' + data.expectedTargets[0] + '`');
    expect(inspectContract(data).checks.find((item) => item.id === 'overlap')?.status).toBe('stop');
    data.contract.artifacts.find((item) => item.path === data.contract.specPath)!.content = '# 空规范';
    expect(inspectContract(data).checks.find((item) => item.id === 'verify')?.status).toBe('stop');
    data.contract.artifacts = [];
    expect(inspectContract(data).ready).toBe(false);
  });
  it('Guard 不得扩大 Fix Spec 表格中授权的文件集合', () => {
    const data = fixture();
    const spec = data.contract.artifacts.find((item) => item.path === data.contract.specPath)!;
    spec.content = spec.content.replace(/(\| 1 \| )`[^`]+`( \|)/, '$1`other.ts`$2');
    expect(inspectContract(data).checks.find((item) => item.id === 'targets')?.status).toBe('stop');
  });
});
