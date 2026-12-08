import type { AuditRule, DomSinkKind, ParsedFile, RuleHit, SourceFile } from '../../types';
import { textAtLine, findMatches, isTestPath } from '../helpers';

function linesOf(file: SourceFile, parsed: ParsedFile | null, kind: string): RuleHit[] {
  if (!parsed) return [];
  return parsed.domSinks
    .filter((sink) => sink.kind === kind)
    .map((sink) => ({
      line: sink.line,
      column: 1,
      excerpt: textAtLine(file.content, sink.line).slice(0, 180),
      detail: '',
      suggestion: '',
    }));
}

function sinkRule(
  id: string,
  title: string,
  category: AuditRule['category'],
  cwe: string,
  kinds: DomSinkKind[],
  detail: string,
  suggestion: string,
  severity: AuditRule['severity'] = 'blocker',
): AuditRule {
  return {
    id,
    title,
    category,
    cwe,
    severity,
    confidence: 'high',
    description: detail,
    filePatterns: [/\.(js|jsx|ts|tsx|html|vue)$/i],
    run({ file, parsed }) {
      if (!parsed) return [];
      const hits: RuleHit[] = [];
      for (const kind of kinds) {
        for (const hit of linesOf(file, parsed, kind)) {
          hits.push({ ...hit, detail, suggestion });
        }
      }
      return hits;
    },
  };
}

export const dangerousHtmlRule = sinkRule(
  'XSS-001',
  'dangerouslySetInnerHTML 注入点',
  'xss',
  'CWE-79',
  ['dangerouslySetInnerHTML'],
  'React 的 dangerouslySetInnerHTML 绕过转义，任何可控字符串都会直接进入 DOM。',
  '改用文本节点渲染；确需富文本时使用经过白名单清洗的 HTML（如 DOMPurify）并固定允许标签。',
);

export const domHtmlSinkRule = sinkRule(
  'XSS-002',
  'innerHTML 系列 DOM 注入',
  'xss',
  'CWE-79',
  ['innerHTML', 'outerHTML', 'insertAdjacentHTML'],
  '把字符串直接写入 innerHTML / outerHTML / insertAdjacentHTML，浏览器会解析其中的脚本与事件属性。',
  '使用 document.createElement + textContent；必须渲染 HTML 时先做白名单清洗，并补充 CSP。',
);

export const dynamicCodeRule = sinkRule(
  'XSS-003',
  '动态代码执行',
  'xss',
  'CWE-95',
  ['eval', 'new-function', 'document.write'],
  'eval / new Function / document.write 会把字符串当代码或文档执行，是典型的注入放大器。',
  '删除动态执行；解析数据用 JSON.parse，渲染用 DOM API，禁止把用户输入拼进代码或文档流。',
);

export const postMessageWildcardRule = sinkRule(
  'XSS-004',
  'postMessage 通配目标源',
  'xss',
  'CWE-346',
  ['postMessage-wildcard'],
  'postMessage 的 targetOrigin 为 *，消息会发送给任意来源的窗口，可能泄露会话数据。',
  '把 targetOrigin 固定为可信源；接收侧同时校验 event.origin 与数据结构。',
  'warning',
);

export const javascriptUrlRule = sinkRule(
  'XSS-007',
  'javascript: 链接',
  'xss',
  'CWE-79',
  ['javascript-url'],
  'href 使用 javascript: 伪协议，点击即执行脚本，常见于 AI 生成的“禁用链接”写法。',
  '改用 button + onClick，或使用 href="#" 并阻止默认行为；不要把可执行协议写进链接。',
);

export const tabnabbingRule: AuditRule = {
  id: 'XSS-005',
  title: '新窗口缺少 noopener',
  category: 'xss',
  cwe: 'CWE-1022',
  severity: 'warning',
  confidence: 'high',
  description: '识别 target=_blank 但缺少 rel=noopener/noreferrer 的链接。',
  filePatterns: [/\.(jsx|tsx|html|htm|vue)$/i],
  run({ file, parsed }) {
    const hits: RuleHit[] = [];
    const seen = new Set<number>();

    for (const element of parsed?.jsxElements ?? []) {
      if (element.name.toLowerCase() !== 'a') continue;
      const targetAttr = element.attributes.find((attr) => attr.name === 'target');
      if (targetAttr?.value !== '_blank') continue;
      const relAttr = element.attributes.find((attr) => attr.name === 'rel');
      const rel = (relAttr?.value ?? '').toLowerCase();
      if (rel.includes('noopener') || rel.includes('noreferrer')) continue;
      if (seen.has(element.line)) continue;
      seen.add(element.line);
      hits.push({
        line: element.line,
        excerpt: textAtLine(file.content, element.line).slice(0, 180),
        detail: 'target=_blank 打开的新窗口能通过 window.opener 改写原页面，形成反向标签劫持。',
        suggestion: '补充 rel="noopener noreferrer"，或使用 JS 打开并显式置空 opener。',
      });
    }

    if (file.language === 'html') {
      for (const match of file.content.matchAll(/<a\b[^>]*>/gi)) {
        const tag = match[0];
        if (!/target\s*=\s*["']_blank["']/i.test(tag)) continue;
        if (/rel\s*=\s*["'][^"']*(noopener|noreferrer)/i.test(tag)) continue;
        const prefix = file.content.slice(0, match.index ?? 0);
        const line = prefix.split('\n').length;
        if (seen.has(line)) continue;
        seen.add(line);
        hits.push({
          line,
          excerpt: tag.slice(0, 180),
          detail: 'HTML 链接以 _blank 打开且缺少 noopener，新窗口可反向控制当前页。',
          suggestion: '为链接补充 rel="noopener noreferrer"。',
        });
      }
    }

    return hits;
  },
};

export const localStorageTokenRule: AuditRule = {
  id: 'XSS-006',
  title: '令牌写入 localStorage',
  category: 'permission',
  cwe: 'CWE-922',
  severity: 'warning',
  confidence: 'high',
  description: '识别把 token / jwt / session 写入 localStorage 的代码。',
  filePatterns: [/\.(js|jsx|ts|tsx|vue)$/i],
  run({ file }) {
    if (isTestPath(file.path)) return [];
    const pattern = /localStorage\.setItem\(\s*['"`][^'"`]*(?:token|jwt|session|auth)[^'"`]*['"`]/i;
    return findMatches(file.content, pattern).map((item) => ({
      line: item.line,
      column: item.column,
      excerpt: item.text.trim().slice(0, 180),
      detail: '长期令牌存放在 localStorage，任意 XSS 都能读取并外传，且无法被 HttpOnly 保护。',
      suggestion: '改用服务端签发的 HttpOnly + Secure + SameSite Cookie；前端只保留短期、可撤销的会话标识。',
    }));
  },
};


