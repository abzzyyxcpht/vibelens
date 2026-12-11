import type { CompiledContract, Finding, SourceFile } from '../types';

export interface ContractCheck {
  id: string;
  label: string;
  status: 'pass' | 'notice' | 'stop';
  detail: string;
}

function artifact(contract: CompiledContract, path: string): string {
  return contract.artifacts.find((item) => item.path === path)?.content ?? '';
}

/** Read the boundary actually being exported, including contracts saved by earlier editions. */
export function readContractScope(contract: CompiledContract) {
  const guard = artifact(contract, contract.rulesPath);
  const list = (heading: string) => {
    const start = guard.indexOf(heading);
    if (start < 0) return [];
    const lines = guard
      .slice(start + heading.length)
      .trimStart()
      .split(/\r?\n/);
    const paths: string[] = [];
    for (const line of lines) {
      const match = line.match(/^\s*- `([^`]+)`\s*$/);
      if (!match) break;
      paths.push(match[1]);
    }
    return paths;
  };
  return { targets: list('- 只允许修改：'), frozen: list('- 严禁修改、重命名、删除、格式化：') };
}

interface QualityInput {
  contract: CompiledContract;
  selected: Finding[];
  findings: Finding[];
  files: SourceFile[];
  expectedTargets?: string[];
  expectedFrozen: string[];
  stale: boolean;
}

function matches(actual: string[], expected: string[]): boolean {
  const paths = new Set(actual);
  return (
    actual.length === paths.size &&
    paths.size === expected.length &&
    expected.every((path) => paths.has(path))
  );
}

function specSection(spec: string, number: number): string {
  const header = '## ' + number + '. ';
  return spec.split(/\n(?=## )/).find((part) => part.startsWith(header)) ?? '';
}

export function inspectContract(input: QualityInput) {
  const { contract, selected } = input;
  const spec = artifact(contract, contract.specPath);
  const guard = artifact(contract, contract.rulesPath);
  const { targets, frozen } = readContractScope(contract);
  const projectFiles = new Set(input.files.map((file) => file.path));
  const targetPaths = new Set(targets);
  const missing = [...targets, ...frozen].filter((path) => !projectFiles.has(path));
  const overlap = frozen.filter((path) => targetPaths.has(path));
  const ids = new Set(selected.map((item) => item.id));
  const outside = input.findings.filter(
    (item) => item.origin !== 'semantic' && item.severity === 'blocker' && !ids.has(item.id),
  ).length;
  const check = (id: string, label: string, ok: boolean, detail: string): ContractCheck => ({
    id,
    label,
    status: ok ? 'pass' : 'stop',
    detail,
  });
  const verifySection = specSection(spec, 6);
  const specTargets = Array.from(
    specSection(spec, 2).matchAll(/^\| \d+ \| `([^`]+)` \|/gm),
    (hit) => hit[1],
  );
  const freezeSection = specSection(spec, 3);
  const specFrozen = Array.from(freezeSection.matchAll(/^\| `([^`]+)` \|/gm), (hit) => hit[1]);
  const checks: ContractCheck[] = [
    check(
      'selection',
      '修复目标',
      !input.stale &&
        selected.length > 0 &&
        selected.length === contract.summary.findings &&
        selected.every(
          (item) => item.suggestion.trim() && targetPaths.has(item.file) && spec.includes(item.ruleId),
        ),
      input.stale
        ? '风险选择或规则集已变化，请重新编译。'
        : `${selected.length} 条基线风险与对应动作需写入规范。`,
    ),
    check(
      'targets',
      '文件白名单',
      targets.length > 0 &&
        targets.length === contract.summary.targets &&
        matches(targets, specTargets) &&
        !missing.length &&
        (!input.expectedTargets || matches(targets, input.expectedTargets)),
      missing.length
        ? `当前项目缺少 ${missing[0]}，请核对版本后重新编译。`
        : `Fix Spec 列出 ${specTargets.length} 个靶点，Guard 授权 ${targets.length} 个，两侧必须一致。`,
    ),
    check(
      'freeze',
      '冻结基线',
      guard.includes('- 严禁修改、重命名、删除、格式化：') &&
        Boolean(freezeSection) &&
        matches(frozen, specFrozen) &&
        matches(frozen, input.expectedFrozen) &&
        frozen.length === contract.summary.frozen,
      `Fix Spec、Guard 与冻结基线应对应同一组文件，基线共 ${input.expectedFrozen.length} 个。`,
    ),
    check(
      'overlap',
      '范围互斥',
      !overlap.length,
      overlap.length ? `同一文件同时允许修改和冻结：${overlap[0]}` : '白名单与冻结清单没有交集。',
    ),
    check(
      'verify',
      '验收条件',
      verifySection.includes('复扫') &&
        verifySection.includes('git diff') &&
        selected.every((item) =>
          verifySection.includes(
            item.origin === 'static'
              ? item.ruleId
              : item.origin === 'supply'
                ? '供应链复扫'
                : '语义深诊复扫',
          ),
        ),
      '验收段须涵盖选定风险来源的复扫与冻结文件差异。',
    ),
    check(
      'artifacts',
      '交付文件',
      spec.includes(contract.contractId) &&
        guard.includes(contract.contractId) &&
        contract.artifacts.every((item) => item.content.trim().length > 0),
      'Fix Spec 与 Guard 须完整并引用同一契约。',
    ),
    {
      id: 'other',
      label: '范围外阻断',
      status: outside ? 'notice' : 'pass',
      detail: outside
        ? `还有 ${outside} 条阻断未纳入本契约，发布前需另行处理。`
        : '当前扫描中的阻断均已纳入。',
    },
  ];
  return { checks, ready: checks.every((item) => item.status !== 'stop') };
}
