import type { AuditRule, RuleHit } from '../../types';
import { findMatches, formatLineList, isClientSourcePath, isTestPath, textAtLine } from '../helpers';

const FIXTURE_ASSIGNMENT = /(?:const|let|var)\s+(?:mock[A-Z]\w*|MOCK_[A-Z0-9_]+|fake[A-Z]\w*)\s*=/;
const PLACEHOLDER_COPY = /coming soon|敬请期待|功能开发中|under construction|work in progress|to be implemented/i;
const EMPTY_HANDLER = /on[A-Z][A-Za-z]*\s*=\s*\{\s*(?:\(\s*\)|function\s*\(\s*\))\s*=>\s*\{\s*\}\s*\}|on[A-Z][A-Za-z]*\s*=\s*\{\s*function\s*\(\s*\)\s*\{\s*\}\s*\}/;
const HANDLER_NAME = /^(handle|on[A-Z]|submit|save|load|fetch|login|logout|pay|checkout|update|delete|create)/;

export const todoMarkerRule: AuditRule = {
  id: 'HOL-001',
  title: '未完成标记遗留',
  category: 'hollow',
  cwe: 'CWE-710',
  severity: 'missing',
  confidence: 'high',
  description: '识别 TODO / FIXME / HACK 等未完成标记，按文件聚合。',
  filePatterns: [/\.(js|jsx|ts|tsx|vue|html?)$/i],
  run({ file, parsed }) {
    const comments = parsed?.comments ?? [];
    if (comments.length === 0) return [];
    const lines = comments.map((comment) => comment.line);
    const first = lines[0];
    return [
      {
        line: first,
        excerpt: textAtLine(file.content, first).slice(0, 180),
        detail: `文件中存在 ${comments.length} 处未完成标记（${formatLineList(lines)}），AI 生成代码常用 TODO 掩盖缺失实现。`,
        suggestion: '逐条转成可执行任务并补齐实现；交付前禁止在生产路径保留 TODO / FIXME。',
      },
    ];
  },
};

export const notImplementedRule: AuditRule = {
  id: 'HOL-002',
  title: '函数直接抛 Not implemented',
  category: 'hollow',
  cwe: 'CWE-710',
  severity: 'blocker',
  confidence: 'high',
  description: '识别函数体只有 throw new Error("Not implemented") 的空壳实现。',
  filePatterns: [/\.(js|jsx|ts|tsx|vue)$/i],
  run({ file, parsed }) {
    if (!parsed) return [];
    const hits: RuleHit[] = [];
    const hasDefaultExport = parsed.exports.some((item) => item.kind === 'default');
    for (const fn of parsed.functions) {
      if (fn.shape !== 'throw-not-implemented') continue;
      const named = fn.name !== '(anonymous)' && fn.name !== 'default';
      const symbols = named ? [fn.name] : [];
      if (hasDefaultExport && !symbols.includes('default')) symbols.push('default');
      hits.push({
        line: fn.line,
        column: 1,
        excerpt: textAtLine(file.content, fn.line).slice(0, 180),
        detail: `函数 ${fn.name} 直接抛出 Not implemented；调用方会立即崩溃，属于典型 AI 空壳交付。`,
        suggestion: '补齐真实实现并补充最小测试；无法实现时移除导出与调用点，不要保留崩溃占位。',
        symbols,
      });
    }
    return hits;
  },
};

export const mockDataRule: AuditRule = {
  id: 'HOL-003',
  title: '静态假数据进入生产路径',
  category: 'hollow',
  cwe: 'CWE-710',
  severity: 'warning',
  confidence: 'high',
  description: '识别 mockX / MOCK_X / fakeX 形式的硬编码数据集，按文件聚合。',
  filePatterns: [/\.(js|jsx|ts|tsx|vue)$/i],
  run({ file }) {
    if (!isClientSourcePath(file.path) || isTestPath(file.path)) return [];
    const matches = findMatches(file.content, FIXTURE_ASSIGNMENT);
    if (matches.length === 0) return [];
    const lines = matches.map((item) => item.line);
    return [
      {
        line: lines[0],
        excerpt: matches[0].text.trim().slice(0, 180),
        detail: `生产源码中定义 ${matches.length} 组静态假数据（${formatLineList(lines)}），界面会显示看似正常的假结果。`,
        suggestion: '接入真实数据源；演示数据只能留在测试或 Storybook，并以显式开关隔离。',
      },
    ];
  },
};

export const placeholderCopyRule: AuditRule = {
  id: 'HOL-004',
  title: '占位文案替代功能',
  category: 'hollow',
  cwe: 'CWE-710',
  severity: 'warning',
  confidence: 'high',
  description: '识别 Coming soon / 功能开发中等占位文案，按文件聚合。',
  filePatterns: [/\.(jsx|tsx|html?)$/i],
  run({ parsed }) {
    if (!parsed) return [];
    const matched = parsed.jsxTexts.filter((item) => PLACEHOLDER_COPY.test(item.text));
    if (matched.length === 0) return [];
    const lines = matched.map((item) => item.line);
    return [
      {
        line: lines[0],
        excerpt: `“${matched[0].text}”`,
        detail: `界面出现 ${matched.length} 处占位文案（${formatLineList(lines)}），功能尚未交付但入口已经暴露。`,
        suggestion: '补齐功能或隐藏入口；不要用占位文案替代可运行逻辑。',
      },
    ];
  },
};

export const emptyHandlerRule: AuditRule = {
  id: 'HOL-005',
  title: '空事件处理器',
  category: 'hollow',
  cwe: 'CWE-710',
  severity: 'warning',
  confidence: 'high',
  description: '识别 onClick={() => {}} 形式的空处理器。',
  filePatterns: [/\.(jsx|tsx)$/i],
  run({ file }) {
    return findMatches(file.content, EMPTY_HANDLER).map((item) => ({
      line: item.line,
      column: item.column,
      excerpt: item.text.trim().slice(0, 180),
      detail: '事件处理器为空，按钮点击后没有任何行为，属于 AI 生成的交互空壳。',
      suggestion: '接入真实处理逻辑；暂不可用的操作需要显式禁用并说明原因。',
    }));
  },
};

export const consoleOnlyHandlerRule: AuditRule = {
  id: 'HOL-006',
  title: '处理器只打印日志',
  category: 'hollow',
  cwe: 'CWE-710',
  severity: 'warning',
  confidence: 'high',
  description: '识别 handleX / onSubmit 等处理器只包含 console 调用。',
  filePatterns: [/\.(js|jsx|ts|tsx|vue)$/i],
  run({ file, parsed }) {
    if (!parsed) return [];
    const hits: RuleHit[] = [];
    for (const fn of parsed.functions) {
      if (fn.shape !== 'console-only' || !HANDLER_NAME.test(fn.name)) continue;
      hits.push({
        line: fn.line,
        column: 1,
        excerpt: textAtLine(file.content, fn.line).slice(0, 180),
        detail: `处理器 ${fn.name} 只有 console 调用，用户操作不会产生任何业务效果。`,
        suggestion: '补齐真实业务调用与错误处理；仅调试用的日志需要删除或降级为开发环境输出。',
        symbols: fn.name === '(anonymous)' ? [] : [fn.name],
      });
    }
    return hits;
  },
};


