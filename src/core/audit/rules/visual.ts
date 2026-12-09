import type { AuditRule, CssDeclaration, ParsedFile, RuleHit, SourceFile } from '../../types';
import { evaluateContrast } from '../contrast';
import { containsEmoji, findMatches, formatLineList, maxPxValue } from '../helpers';

const AI_HEX = /#(?:6366f1|818cf8|8b5cf6|a78bfa|a855f7|c084fc|7c3aed|9333ea|6d28d9|4f46e5|4338ca)\b/i;
const AI_CLASS = /\b(?:from|via|to|bg|text|border|ring|shadow)-(?:indigo|violet|purple)-(?:400|500|600|700)\b/i;
const GRADIENT_WITH_PALETTE = /gradient\([^)]*(?:#6366f1|#8b5cf6|#a855f7|#7c3aed|indigo|violet|purple)[^)]*\)/i;
const GRADIENT_CLASS = /bg-gradient-to-[a-z]+\s+from-(?:indigo|violet|purple)-\d{3}/i;
const GLASS_CLASS = /backdrop-blur(?:-[a-z]+)?/i;
const LARGE_RADIUS_CLASS = /rounded-(?:2xl|3xl|full|\[[^\]]+\])/i;
const LARGE_SHADOW_CLASS = /shadow-(?:xl|2xl|\[[^\]]+\])/i;
const SLOGAN =
  /supercharge|unlock the power|transform your|revolutionize|next-generation|ai-powered|effortlessly|seamless experience/i;

interface VisualMatch {
  line: number;
  text: string;
}

function dedupe(matches: VisualMatch[]): VisualMatch[] {
  const seen = new Set<number>();
  const result: VisualMatch[] = [];
  for (const match of matches.sort((a, b) => a.line - b.line)) {
    if (seen.has(match.line)) continue;
    seen.add(match.line);
    result.push(match);
  }
  return result;
}

function aggregate(matches: VisualMatch[], detail: string, suggestion: string): RuleHit[] {
  const unique = dedupe(matches);
  if (unique.length === 0) return [];
  return [
    {
      line: unique[0].line,
      column: 1,
      excerpt: unique[0].text.trim().slice(0, 180),
      detail: `${detail} 共 ${unique.length} 处（${formatLineList(unique.map((item) => item.line))}）。`,
      suggestion,
    },
  ];
}

function declarationsOf(parsed: ParsedFile | null): CssDeclaration[] {
  return parsed?.css ?? [];
}

function declarationMatches(parsed: ParsedFile | null, predicate: (declaration: CssDeclaration) => boolean): VisualMatch[] {
  return declarationsOf(parsed)
    .filter(predicate)
    .map((declaration) => ({
      line: declaration.line,
      text: `${declaration.property}: ${declaration.value}`,
    }));
}

function lineMatches(file: SourceFile, pattern: RegExp): VisualMatch[] {
  return findMatches(file.content, pattern).map((item) => ({ line: item.line, text: item.text.trim() }));
}

export const aiPaletteRule: AuditRule = {
  id: 'VIS-001',
  title: 'AI 模板紫蓝调色板',
  category: 'visual',
  cwe: 'CWE-1059',
  severity: 'warning',
  confidence: 'high',
  description: '识别 indigo / violet / purple 模板色与对应 Tailwind 类。',
  filePatterns: [/\.(css|scss|js|jsx|ts|tsx|html|vue)$/i],
  run({ file, parsed }) {
    const matches =
      file.language === 'css'
        ? declarationMatches(parsed, (declaration) => AI_HEX.test(declaration.value) || AI_CLASS.test(declaration.value))
        : [...lineMatches(file, AI_HEX), ...lineMatches(file, AI_CLASS)];
    return aggregate(
      matches,
      '检测到 AI 模板惯用的紫蓝 / 靛青装饰色',
      '替换为项目主色 --indigo 与中性灰阶；强调色只保留一种，风险色只表达风险。',
    );
  },
};

export const marketingGradientRule: AuditRule = {
  id: 'VIS-002',
  title: '营销式紫蓝渐变',
  category: 'visual',
  cwe: 'CWE-1059',
  severity: 'warning',
  confidence: 'high',
  description: '识别带紫蓝色标的 linear/radial/conic 渐变与渐变类。',
  filePatterns: [/\.(css|scss|js|jsx|ts|tsx|html|vue)$/i],
  run({ file, parsed }) {
    const cssMatches =
      file.language === 'css'
        ? declarationMatches(
            parsed,
            (declaration) => declaration.value.includes('gradient(') && (AI_HEX.test(declaration.value) || AI_CLASS.test(declaration.value)),
          )
        : [];
    const codeMatches = file.language === 'css' ? [] : [...lineMatches(file, GRADIENT_WITH_PALETTE), ...lineMatches(file, GRADIENT_CLASS)];
    return aggregate(
      [...cssMatches, ...codeMatches],
      '检测到紫蓝营销渐变',
      '改为纯色底 + 1px 分割线；层级依靠线宽、留白与字号，而不是渐变。',
    );
  },
};

export const glassmorphismRule: AuditRule = {
  id: 'VIS-003',
  title: '毛玻璃叠层',
  category: 'visual',
  cwe: 'CWE-1059',
  severity: 'warning',
  confidence: 'high',
  description: '识别 backdrop-filter: blur 与 backdrop-blur 类。',
  filePatterns: [/\.(css|scss|js|jsx|ts|tsx|html|vue)$/i],
  run({ file, parsed }) {
    const cssMatches =
      file.language === 'css'
        ? declarationMatches(
            parsed,
            (declaration) => declaration.property.includes('backdrop-filter') && declaration.value.includes('blur'),
          )
        : [];
    const codeMatches = file.language === 'css' ? [] : lineMatches(file, GLASS_CLASS);
    return aggregate([...cssMatches, ...codeMatches], '检测到毛玻璃叠层', '使用实色面板与 1px 描边表达层级，禁止模糊背景。');
  },
};

export const oversizedRadiusRule: AuditRule = {
  id: 'VIS-004',
  title: '圆角超出工程约束',
  category: 'visual',
  cwe: 'CWE-1059',
  severity: 'warning',
  confidence: 'high',
  description: '识别 >=16px 的圆角与 2xl/3xl/full 圆角类。',
  filePatterns: [/\.(css|scss|js|jsx|ts|tsx|html|vue)$/i],
  run({ file, parsed }) {
    let maxRadius = 0;
    const cssMatches =
      file.language === 'css'
        ? declarationMatches(parsed, (declaration) => {
            if (!declaration.property.includes('border-radius')) return false;
            const value = maxPxValue(declaration.value);
            if (value >= 16) {
              maxRadius = Math.max(maxRadius, value);
              return true;
            }
            return false;
          })
        : [];
    const codeMatches = file.language === 'css' ? [] : lineMatches(file, LARGE_RADIUS_CLASS);
    const detail = maxRadius > 0 ? `圆角超出 2–4px 约束（最大 ${maxRadius}px）` : '出现胶囊 / 超大圆角';
    return aggregate([...cssMatches, ...codeMatches], detail, '统一收紧到 2px / 3px / 4px，不使用胶囊按钮。');
  },
};

export const heavyShadowRule: AuditRule = {
  id: 'VIS-005',
  title: '重阴影层级',
  category: 'visual',
  cwe: 'CWE-1059',
  severity: 'warning',
  confidence: 'high',
  description: '识别模糊半径 ≥24px 的阴影与 Tailwind 超大阴影类。',
  filePatterns: [/\.(css|scss|js|jsx|ts|tsx|html|vue)$/i],
  run({ file, parsed }) {
    let maxBlur = 0;
    const cssMatches =
      file.language === 'css'
        ? declarationMatches(parsed, (declaration) => {
            if (!declaration.property.includes('box-shadow')) return false;
            const value = maxPxValue(declaration.value);
            if (value >= 24) {
              maxBlur = Math.max(maxBlur, value);
              return true;
            }
            return false;
          })
        : [];
    const codeMatches = file.language === 'css' ? [] : lineMatches(file, LARGE_SHADOW_CLASS);
    const detail = maxBlur > 0 ? `阴影模糊半径超出工程约束（最大 ${maxBlur}px）` : '出现重阴影 / 弥散阴影';
    return aggregate([...cssMatches, ...codeMatches], detail, '删除阴影，改用 1px 线、底色差与留白建立层级。');
  },
};

export const emojiRule: AuditRule = {
  id: 'VIS-006',
  title: '界面文案出现 Emoji',
  category: 'visual',
  cwe: 'CWE-1059',
  severity: 'warning',
  confidence: 'high',
  description: '识别 JSX / HTML 文本节点中的 Emoji。',
  filePatterns: [/\.(jsx|tsx|html?|vue)$/i],
  run({ parsed }) {
    const matched = (parsed?.jsxTexts ?? []).filter((item) => containsEmoji(item.text));
    if (matched.length === 0) return [];
    return [
      {
        line: matched[0].line,
        column: 1,
        excerpt: matched[0].text.slice(0, 180),
        detail: `界面文案出现 ${matched.length} 处 Emoji（${formatLineList(matched.map((item) => item.line))}）。`,
        suggestion: '删除 Emoji，用文字层级、1px 线与单一强调色建立信息结构。',
      },
    ];
  },
};

export const contrastRule: AuditRule = {
  id: 'VIS-008',
  title: '文本对比度低于 WCAG AA',
  category: 'visual',
  cwe: 'CWE-1059',
  severity: 'warning',
  confidence: 'high',
  description: '按 CSS 真实颜色与 WCAG 2.2 相对亮度公式计算对比度，正文低于 4.5:1、大字号低于 3:1 时提示。',
  filePatterns: [/\.(css|scss|vue)$/i],
  run({ parsed, facts }) {
    const variables: Record<string, string> = {};
    const cssPaths = [...facts.contentByPath.keys()].filter((path) => /\.(css|scss|vue)$/i.test(path)).sort();
    for (const path of cssPaths) {
      // 双主题：暗色令牌不能覆盖浅色主题的全局变量，否则浅色按钮会被误判为低对比度。
      const content = (facts.contentByPath.get(path) ?? '').replace(/\[data-theme[^\]]*\]\s*\{[^{}]*\}/gi, ' ');
      for (const match of content.matchAll(/(--[\w-]+)\s*:\s*([^;}\n]+)/g)) {
        variables[match[1]] = match[2].trim();
      }
    }
    const lightDeclarations = (parsed?.css ?? []).filter(
      (declaration) => !/\[data-theme/i.test(declaration.selector),
    );
    const hits = evaluateContrast(lightDeclarations, variables);
    if (hits.length === 0) return [];
    const worst = [...hits].sort((a, b) => a.ratio - b.ratio || a.line - b.line)[0];
    const samples = hits
      .slice(0, 3)
      .map((hit) => `${hit.selector} ${hit.foreground} / ${hit.background} = ${hit.ratio.toFixed(2)}:1`)
      .join('；');
    return [
      {
        line: worst.line,
        column: 1,
        excerpt: `${worst.selector} { color: ${worst.foreground} } · 背景 ${worst.background}`,
        detail: `检测到 ${hits.length} 处文本对比度不足（${samples}）；最低 ${worst.ratio.toFixed(
          2,
        )}:1，低于 WCAG 2.2 AA ${worst.largeText ? '大字号 3:1' : '正文 4.5:1'} 阈值。`,
        suggestion: `把 ${worst.selector} 的文字色加深或背景提亮到至少 ${worst.threshold}:1；正文优先使用 --ink / --ink-2，辅助信息最低保持 4.5:1。`,
      },
    ];
  },
};

export const sloganRule: AuditRule = {
  id: 'VIS-007',
  title: '营销口号文案',
  category: 'visual',
  cwe: 'CWE-1059',
  severity: 'warning',
  confidence: 'high',
  description: '识别 supercharge / unlock / transform 等营销口号。',
  filePatterns: [/\.(jsx|tsx|html?|vue)$/i],
  run({ parsed }) {
    const matched = (parsed?.jsxTexts ?? []).filter((item) => SLOGAN.test(item.text));
    if (matched.length === 0) return [];
    return [
      {
        line: matched[0].line,
        column: 1,
        excerpt: matched[0].text.slice(0, 180),
        detail: `出现 ${matched.length} 处营销口号（${formatLineList(matched.map((item) => item.line))}）。`,
        suggestion: '改为可验证的事实描述，例如文件数、行号、影响面、规则编号。',
      },
    ];
  },
};

