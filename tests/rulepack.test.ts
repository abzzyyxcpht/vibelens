import { describe, expect, it } from 'vitest';
import { RULE_PRESETS, resolvePresetRuleIds, ruleMatchesPreset } from '../src/core/audit/presets';
import {
  assetBudgetRule,
  htmlLangRule,
  narrowScreenRule,
  viewportRule,
} from '../src/core/audit/rules/deployReady';
import {
  ensureRulesRegistered,
  exportImportedRulePack,
  importRulePack,
  listImportedRulePacks,
} from '../src/core/audit/rules';
import { ruleRegistry } from '../src/core/registry';
import type { AuditRule, ParsedFile, ProjectFacts, RulePackSpec, SourceFile } from '../src/core/types';

function makeRule(id: string, category: AuditRule['category']): AuditRule {
  return {
    id,
    title: id,
    category,
    cwe: 'CWE-1059',
    severity: 'warning',
    confidence: 'high',
    description: '测试规则',
    filePatterns: [/\.ts$/],
    run: () => [],
  };
}

function makeFile(path: string, content: string): SourceFile {
  return { path, content, bytes: content.length, language: 'html' };
}

function makeFacts(contentByPath: Map<string, string>): ProjectFacts {
  return {
    allPaths: [...contentByPath.keys()],
    parsedByPath: new Map(),
    contentByPath,
    dependencyNames: new Set(),
    importedPackages: new Set(),
    entryHtmlPath: 'index.html',
    hasViteConfig: true,
  };
}

function makePack(name: string, ruleId: string, count = 1): RulePackSpec {
  return {
    format: 'vibelens.rulepack/1',
    name,
    rules: Array.from({ length: count }, (_, index) => ({
      id: count === 1 ? ruleId : `${ruleId}-${index}`,
      title: `自定义规则 ${index + 1}`,
      category: 'deploy',
      cwe: 'CWE-706',
      severity: 'warning',
      description: '自定义静态部署检查',
      suggestion: '按规则说明修复。',
      fileExtensions: ['html'],
      pattern: '<meta\\s+name="generator"',
      flags: 'i',
    })),
  };
}

describe('rule presets', () => {
  const rules = [
    makeRule('SECRET-001', 'secret'),
    makeRule('XSS-001', 'xss'),
    makeRule('DEPLOY-001', 'deploy'),
    makeRule('VIEWPORT-001', 'visual'),
    makeRule('HOLLOW-001', 'hollow'),
  ];

  it('全栈预设匹配所有规则', () => {
    expect(rules.every((rule) => ruleMatchesPreset('full', rule))).toBe(true);
  });

  it('安全预设只保留凭证、权限与 XSS', () => {
    expect(ruleMatchesPreset('security', rules[0])).toBe(true);
    expect(ruleMatchesPreset('security', rules[1])).toBe(true);
    expect(ruleMatchesPreset('security', rules[2])).toBe(false);
    expect(ruleMatchesPreset('security', rules[4])).toBe(false);
  });

  it('交卷预设包含部署、凭证与 10 秒核验专属规则', () => {
    expect(ruleMatchesPreset('deploy-ready', rules[2])).toBe(true);
    expect(ruleMatchesPreset('deploy-ready', rules[3])).toBe(true);
    expect(ruleMatchesPreset('deploy-ready', rules[1])).toBe(false);
    expect(ruleMatchesPreset('deploy-ready', rules[4])).toBe(false);
  });

  it('解析出的规则 ID 升序且覆盖三套预设', () => {
    const ids = resolvePresetRuleIds('deploy-ready', rules);
    expect(ids).toEqual(['DEPLOY-001', 'SECRET-001', 'VIEWPORT-001']);
    expect(RULE_PRESETS.map((preset) => preset.id)).toEqual(['full', 'deploy-ready', 'security']);
    expect(resolvePresetRuleIds('security', rules)).toEqual(['SECRET-001', 'XSS-001']);
  });

  it('内置交卷规则全部挂载在注册表并归属 deploy-ready', () => {
    ensureRulesRegistered();
    const registered = ruleRegistry.list();
    for (const id of ['VIEWPORT-001', 'MOBILE-001', 'ASSET-001', 'ASSET-002', 'A11Y-001']) {
      const rule = registered.find((item) => item.id === id);
      expect(rule).toBeTruthy();
      expect(ruleMatchesPreset('deploy-ready', rule as AuditRule)).toBe(true);
    }
  });
});

describe('custom rule packs', () => {
  it('导入合法规则包并原样导出', () => {
    const imported = importRulePack(makePack('community-deploy', 'CUSTOM-DEPLOY-001'));
    expect(imported).toBe(1);
    expect(listImportedRulePacks().some((pack) => pack.name === 'community-deploy')).toBe(true);

    const exported = exportImportedRulePack('community-deploy');
    expect(exported).not.toBeNull();
    const parsed = JSON.parse(exported as string) as RulePackSpec;
    expect(parsed.format).toBe('vibelens.rulepack/1');
    expect(parsed.rules[0].id).toBe('CUSTOM-DEPLOY-001');
    expect(exportImportedRulePack('missing-pack')).toBeNull();
  });

  it('拒绝格式不符、空包与超过 50 条的规则包', () => {
    const badFormat = { ...makePack('bad-format', 'CUSTOM-001'), format: 'unknown/1' } as unknown as RulePackSpec;
    expect(() => importRulePack(badFormat)).toThrow('规则包格式不受支持');
    expect(() => importRulePack({ format: 'vibelens.rulepack/1', name: 'empty', rules: [] })).toThrow('规则包为空');
    expect(() => importRulePack(makePack('too-many', 'CUSTOM-MANY', 51))).toThrow('单个规则包最多 50 条规则');
  });
});

describe('deploy-ready rules', () => {
  it('VIEWPORT-001 命中缺少 viewport 的 index.html', () => {
    const file = makeFile('index.html', '<html lang="zh-CN"><head><title>demo</title></head></html>');
    expect(viewportRule.run({ file, facts: makeFacts(new Map()) })).toHaveLength(1);

    const fixed = makeFile(
      'index.html',
      '<html lang="zh-CN"><head><meta name="viewport" content="width=device-width, initial-scale=1" /></head></html>',
    );
    expect(viewportRule.run({ file: fixed, facts: makeFacts(new Map()) })).toHaveLength(0);
  });

  it('A11Y-001 命中缺少 lang 的 html', () => {
    const file = makeFile('index.html', '<html><head></head></html>');
    expect(htmlLangRule.run({ file, facts: makeFacts(new Map()) })).toHaveLength(1);
  });

  it('MOBILE-001 命中窄屏固定宽度', () => {
    const parsed: ParsedFile = {
      path: 'src/app.css',
      language: 'css',
      loc: 12,
      imports: [],
      exports: [],
      calls: [],
      domSinks: [],
      jsxTexts: [],
      jsxElements: [],
      functions: [],
      comments: [],
      css: [{ property: 'min-width', value: '960px', selector: '.app', line: 12 }],
      hasJsx: false,
    };
    const hits = narrowScreenRule.run({
      file: { path: 'src/app.css', content: '.app { min-width: 960px; }', bytes: 28, language: 'css' },
      parsed,
      facts: makeFacts(new Map()),
    });
    expect(hits).toHaveLength(1);
    expect(hits[0].line).toBe(12);
  });

  it('ASSET-001 在静态资源超过 8 MB 预算时预警', () => {
    const contentByPath = new Map<string, string>([
      ['index.html', '<html lang="zh-CN"></html>'],
      ['public/hero.png', 'x'.repeat(8 * 1024 * 1024 + 8)],
    ]);
    const hits = assetBudgetRule.run({
      file: makeFile('index.html', '<html lang="zh-CN"></html>'),
      facts: makeFacts(contentByPath),
    });
    expect(hits).toHaveLength(1);
    expect(hits[0].detail).toContain('超过 8 MB 预算');
  });
});
