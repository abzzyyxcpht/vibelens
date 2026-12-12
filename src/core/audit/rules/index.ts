import { ruleRegistry } from '../../registry';
import type { AuditRule, FindingCategory, RulePackSpec, Severity } from '../../types';
import { findMatches } from '../helpers';
import { processEnvRule } from './deploy';
import {
  absoluteAssetRule,
  absoluteBaseRule,
  browserRouterRule,
  localhostEndpointRule,
  nodeBuiltinRule,
} from './deploy';
import { assetBudgetRule, assetWeightRule, htmlLangRule, narrowScreenRule, viewportRule } from './deployReady';
import {
  consoleOnlyHandlerRule,
  emptyHandlerRule,
  mockDataRule,
  notImplementedRule,
  placeholderCopyRule,
  todoMarkerRule,
} from './hollow';
import {
  clientRoleGateRule,
  highEntropySecretRule,
  openRlsPolicyRule,
  openSecurityRulesRule,
  secretTokenRule,
  serviceRoleJwtRule,
  wildcardCorsRule,
} from './secrets';
import {
  dangerousHtmlRule,
  domHtmlSinkRule,
  dynamicCodeRule,
  javascriptUrlRule,
  localStorageTokenRule,
  postMessageWildcardRule,
  tabnabbingRule,
} from './xss';
import {
  aiPaletteRule,
  contrastRule,
  emojiRule,
  glassmorphismRule,
  heavyShadowRule,
  marketingGradientRule,
  oversizedRadiusRule,
  sloganRule,
} from './visual';
import { goCommandRule, goTlsSecretRule } from './go';
import { pathTraversalRule, sqlInjectionRule, ssrfRule } from './injection';
import {
  pythonDeserializationRule,
  pythonExecutionRule,
  pythonSecretRule,
  pythonUnsafeConfigRule,
} from './python';

const RULES: AuditRule[] = [
  secretTokenRule,
  highEntropySecretRule,
  serviceRoleJwtRule,
  openSecurityRulesRule,
  openRlsPolicyRule,
  clientRoleGateRule,
  wildcardCorsRule,
  sqlInjectionRule,
  pathTraversalRule,
  ssrfRule,
  dangerousHtmlRule,
  domHtmlSinkRule,
  dynamicCodeRule,
  postMessageWildcardRule,
  tabnabbingRule,
  localStorageTokenRule,
  javascriptUrlRule,
  absoluteBaseRule,
  absoluteAssetRule,
  browserRouterRule,
  processEnvRule,
  nodeBuiltinRule,
  localhostEndpointRule,
  todoMarkerRule,
  notImplementedRule,
  mockDataRule,
  placeholderCopyRule,
  emptyHandlerRule,
  consoleOnlyHandlerRule,
  aiPaletteRule,
  marketingGradientRule,
  glassmorphismRule,
  oversizedRadiusRule,
  heavyShadowRule,
  emojiRule,
  contrastRule,
  sloganRule,
  pythonExecutionRule,
  pythonSecretRule,
  pythonDeserializationRule,
  pythonUnsafeConfigRule,
  goCommandRule,
  goTlsSecretRule,
  viewportRule,
  narrowScreenRule,
  assetBudgetRule,
  assetWeightRule,
  htmlLangRule,
];

let registered = false;
export const BUILTIN_RULE_COUNT = RULES.length;
const IMPORTED_PACKS = new Map<string, RulePackSpec>();

export function ensureRulesRegistered(): void {
  if (registered) return;
  for (const rule of RULES) {
    if (!ruleRegistry.has(rule.id)) ruleRegistry.register(rule);
  }
  registered = true;
}

const CATEGORIES: FindingCategory[] = [
  'secret',
  'permission',
  'xss',
  'deploy',
  'hollow',
  'visual',
  'dependency',
  'logic',
];
const SEVERITIES: Severity[] = ['blocker', 'warning', 'missing'];

function patternRuleFromSpec(
  packName: string,
  spec: RulePackSpec['rules'][number],
): AuditRule {
  const extensions = spec.fileExtensions
    .map((extension) => extension.replace(/^\./, '').replace(/[^a-z0-9]/gi, ''))
    .filter(Boolean);
  if (extensions.length === 0) throw new Error(`规则 ${spec.id} 缺少文件扩展名`);
  if (extensions.length > 20) throw new Error(`规则 ${spec.id} 扩展名过多`);
  const patternSource = spec.pattern;
  if (!patternSource || patternSource.length > 500) throw new Error(`规则 ${spec.id} 正则长度非法`);
  const flags = (spec.flags ?? 'i').replace(/[gy]/g, '').replace(/[^imsu]/g, '');
  const linePattern = new RegExp(patternSource, flags);
  const extensionPattern = new RegExp(`\\.(${extensions.join('|')})$`, 'i');

  return {
    id: `PACK-${packName}-${spec.id}`,
    title: spec.title || spec.id,
    category: CATEGORIES.includes(spec.category) ? spec.category : 'visual',
    cwe: spec.cwe || 'CWE-1059',
    severity: SEVERITIES.includes(spec.severity) ? spec.severity : 'warning',
    confidence: 'medium',
    description: spec.description || '社区规则包',
    filePatterns: [extensionPattern],
    run({ file }) {
      return findMatches(file.content, linePattern).map((item) => ({
        line: item.line,
        column: item.column,
        excerpt: item.text.trim().slice(0, 180),
        detail: spec.description || '命中社区规则包模式',
        suggestion: spec.suggestion || '按规范修复该模式。',
      }));
    },
  };
}

export function importRulePack(spec: RulePackSpec): number {
  if (spec.format !== 'vibelens.rulepack/1') throw new Error('规则包格式不受支持');
  if (!Array.isArray(spec.rules) || spec.rules.length === 0) throw new Error('规则包为空');
  if (spec.rules.length > 50) throw new Error('单个规则包最多 50 条规则');
  const packName = (spec.name || 'community').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'community';
  IMPORTED_PACKS.set(packName, { ...spec, name: packName });
  let imported = 0;
  for (const item of spec.rules) {
    const rule = patternRuleFromSpec(packName, item);
    if (ruleRegistry.has(rule.id)) continue;
    ruleRegistry.register(rule);
    imported += 1;
  }
  return imported;
}

export function exportRuleManifest(): string {  ensureRulesRegistered();
  const manifest = {
    format: 'vibelens.rule-manifest/1',
    generatedBy: '码镜 VibeLens Layer 0',
    rules: ruleRegistry.list().map((rule) => ({
      id: rule.id,
      title: rule.title,
      category: rule.category,
      cwe: rule.cwe,
      severity: rule.severity,
      confidence: rule.confidence,
      description: rule.description,
      filePatterns: rule.filePatterns.map((pattern) => pattern.source),
    })),
  };
  return JSON.stringify(manifest, null, 2);
}

export function listImportedRulePacks(): RulePackSpec[] {
  return [...IMPORTED_PACKS.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function exportImportedRulePack(name: string): string | null {
  const pack = IMPORTED_PACKS.get(name);
  return pack ? JSON.stringify(pack, null, 2) : null;
}
