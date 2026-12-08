import type { AuditRule, FindingCategory, RulePresetId, RulePresetSpec } from '../types';

export const RULE_PRESETS: RulePresetSpec[] = [
  {
    id: 'full',
    label: '全栈默认',
    caption: '凭证、权限、XSS、部署、空洞、视觉，全部规则',
  },
  {
    id: 'deploy-ready',
    label: '交卷 10 秒核验',
    caption: '硬编码密钥、静态白屏、移动端视口与静态资源体积',
  },
  {
    id: 'security',
    label: '仅安全',
    caption: '凭证、权限、XSS 三类高置信阻断',
  },
];

const SECURITY_CATEGORIES: FindingCategory[] = ['secret', 'permission', 'xss'];

const DEPLOY_READY_EXTRA = new Set([
  'VIEWPORT-001',
  'MOBILE-001',
  'ASSET-001',
  'ASSET-002',
  'A11Y-001',
]);

export function ruleMatchesPreset(preset: RulePresetId, rule: AuditRule): boolean {
  if (preset === 'full') return true;
  if (preset === 'security') return SECURITY_CATEGORIES.includes(rule.category);
  return (
    rule.category === 'deploy' || rule.category === 'secret' || DEPLOY_READY_EXTRA.has(rule.id)
  );
}

export function resolvePresetRuleIds(preset: RulePresetId, rules: AuditRule[]): string[] {
  return rules
    .filter((rule) => ruleMatchesPreset(preset, rule))
    .map((rule) => rule.id)
    .sort();
}

export function presetLabel(preset: RulePresetId): string {
  return RULE_PRESETS.find((item) => item.id === preset)?.label ?? preset;
}
