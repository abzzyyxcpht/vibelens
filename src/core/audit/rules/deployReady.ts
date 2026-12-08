import type { AuditRule, RuleHit } from '../../types';
import { findMatches } from '../helpers';

/**
 * 「静态部署与交卷 10 秒核验」专属规则。
 * 接入层总量上限为 12 MB，因此静态资源预算取 8 MB 才能在范围内真实生效；
 * 构建产物超过 20 MB 时，静态资源总量必然已超过该预算，同样会被提示。
 */
export const ASSET_BUDGET_BYTES = 8 * 1024 * 1024;
export const HEAVY_ASSET_BYTES = 2 * 1024 * 1024;

const ASSET_PATTERN = /\.(png|jpe?g|webp|gif|svg|ico|woff2?|ttf|otf|mp4|webm|mp3|wav|pdf)$/i;

function utf8Bytes(text: string): number {
  return new TextEncoder().encode(text).length;
}

export const viewportRule: AuditRule = {
  id: 'VIEWPORT-001',
  title: '缺少移动端视口声明',
  category: 'visual',
  cwe: 'CWE-1059',
  severity: 'warning',
  confidence: 'high',
  description: 'index.html 缺少 viewport meta，手机浏览器会按 980px 桌面宽度缩放，出现横向裁切。',
  filePatterns: [/^index\.html?$/i],
  run({ file }) {
    if (/<meta[^>]+name\s*=\s*["']viewport["'][^>]*>/i.test(file.content)) return [];
    return [
      {
        line: 1,
        excerpt: '<head> 中未声明 viewport',
        detail: '缺少 viewport meta，移动端浏览器按桌面宽度渲染，375px 屏幕会出现横向溢出与文字过小。',
        suggestion:
          '在 <head> 中加入 <meta name="viewport" content="width=device-width, initial-scale=1" />，并用媒体查询收敛窄屏布局。',
      },
    ];
  },
};

export const narrowScreenRule: AuditRule = {
  id: 'MOBILE-001',
  title: '窄屏固定宽度溢出隐患',
  category: 'visual',
  cwe: 'CWE-1059',
  severity: 'warning',
  confidence: 'medium',
  description: '识别 CSS 中 ≥ 640px 的固定 min-width / width，375px 屏幕会横向溢出。',
  filePatterns: [/\.(css|scss)$/i],
  run({ parsed }) {
    if (!parsed?.css) return [];
    const hits: RuleHit[] = [];
    const seen = new Set<string>();
    for (const declaration of parsed.css) {
      if (declaration.property !== 'min-width' && declaration.property !== 'width') continue;
      const match = /^(\d+)px$/.exec(declaration.value.trim());
      if (!match) continue;
      const pixels = Number(match[1]);
      const threshold = declaration.property === 'min-width' ? 640 : 900;
      if (pixels < threshold) continue;
      const key = `${declaration.selector}|${declaration.property}`;
      if (seen.has(key)) continue;
      seen.add(key);
      hits.push({
        line: declaration.line,
        excerpt: `${declaration.selector} { ${declaration.property}: ${declaration.value} }`.slice(0, 180),
        detail: `固定 ${declaration.property} ${pixels}px 超过手机视口（375px），窄屏会横向溢出或压缩正文。`,
        suggestion:
          '改为 max-width: 100%、grid/flex 自适应或加入 @media (max-width: 640px) 断点，375px 下不得出现横向滚动。',
      });
    }
    return hits;
  },
};

export const assetBudgetRule: AuditRule = {
  id: 'ASSET-001',
  title: '静态资源总体积偏大',
  category: 'deploy',
  cwe: 'CWE-706',
  severity: 'warning',
  confidence: 'high',
  description: `静态资源（图片 / 字体 / 媒体）总量超过 ${ASSET_BUDGET_BYTES / 1024 / 1024} MB 时提示部署体积偏大。`,
  filePatterns: [/^index\.html?$/i],
  run({ facts }) {
    let total = 0;
    let largest = { path: '', bytes: 0 };
    for (const path of facts.allPaths) {
      if (!ASSET_PATTERN.test(path)) continue;
      const bytes = utf8Bytes(facts.contentByPath.get(path) ?? '');
      total += bytes;
      if (bytes > largest.bytes) largest = { path, bytes };
    }
    if (total < ASSET_BUDGET_BYTES) return [];
    const megabytes = (total / 1024 / 1024).toFixed(1);
    return [
      {
        line: 1,
        excerpt: `静态资源合计 ${megabytes} MB`,
        detail: `图片 / 字体 / 媒体合计 ${megabytes} MB，超过 ${ASSET_BUDGET_BYTES / 1024 / 1024} MB 预算；移动端首屏与静态托管构建都会明显变慢。`,
        suggestion: `压缩最大资源 ${largest.path || '（未识别）'}（${(largest.bytes / 1024 / 1024).toFixed(
          1,
        )} MB），优先转 WebP / AVIF，字体按字重子集化，媒体改为懒加载。`,
      },
    ];
  },
};

export const assetWeightRule: AuditRule = {
  id: 'ASSET-002',
  title: '单个静态资源过重',
  category: 'deploy',
  cwe: 'CWE-706',
  severity: 'missing',
  confidence: 'high',
  description: `识别单个超过 ${HEAVY_ASSET_BYTES / 1024 / 1024} MB 的图片、字体或媒体文件。`,
  filePatterns: [ASSET_PATTERN],
  run({ file }) {
    const bytes = utf8Bytes(file.content);
    if (bytes < HEAVY_ASSET_BYTES) return [];
    return [
      {
        line: 1,
        excerpt: `${(bytes / 1024 / 1024).toFixed(1)} MB`,
        detail: `单个静态资源 ${(bytes / 1024 / 1024).toFixed(1)} MB，会直接拖慢首屏。`,
        suggestion: '压缩该资源或改为懒加载；图片优先输出 WebP / AVIF，并设置明确尺寸避免布局抖动。',
      },
    ];
  },
};

export const htmlLangRule: AuditRule = {
  id: 'A11Y-001',
  title: '页面缺少 lang 声明',
  category: 'visual',
  cwe: 'CWE-1059',
  severity: 'missing',
  confidence: 'high',
  description: 'html 标签缺少 lang 时，屏幕阅读器与部分浏览器会使用错误语言。',
  filePatterns: [/^index\.html?$/i],
  run({ file }) {
    const match = findMatches(file.content, /<html\b[^>]*>/i)[0];
    if (match && /\blang\s*=/i.test(match.text)) return [];
    return [
      {
        line: match?.line ?? 1,
        excerpt: match?.text.trim().slice(0, 120) ?? '<html>',
        detail: 'html 标签缺少 lang 属性，辅助技术无法确定朗读语言。',
        suggestion: '改为 <html lang="zh-CN">（或项目实际语言）。',
      },
    ];
  },
};
