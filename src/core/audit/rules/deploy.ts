import type { AuditRule, RuleHit } from '../../types';
import { findMatches, isClientSourcePath, isTestPath, textAtLine } from '../helpers';

const NODE_BUILTINS = new Set([
  'fs',
  'path',
  'os',
  'crypto',
  'child_process',
  'http',
  'https',
  'net',
  'stream',
  'util',
  'url',
  'zlib',
  'buffer',
  'events',
  'assert',
  'worker_threads',
]);

export const absoluteBaseRule: AuditRule = {
  id: 'DEP-001',
  title: '构建 base 指向域名根',
  category: 'deploy',
  cwe: 'CWE-706',
  severity: 'warning',
  confidence: 'high',
  description: '识别 base 为 / 或 /子路径/ 的构建配置，子路径静态托管会全量 404。',
  filePatterns: [/(^|\/)(vite|webpack|next)\.config\.[a-z]+$/i],
  run({ file }) {
    return findMatches(file.content, /base\s*:\s*['"]\/[^'"]*['"]/i).map((item) => ({
      line: item.line,
      column: item.column,
      excerpt: item.text.trim().slice(0, 180),
      detail: 'base 以 / 开头，资源 URL 固定到域名根；部署到 GitHub Pages 或个人站点子目录时全部 404。',
      suggestion: "改为 base: './'，并使用相对资源路径；若确定根域部署，需要在契约中记录例外。",
    }));
  },
};

export const absoluteAssetRule: AuditRule = {
  id: 'DEP-002',
  title: 'HTML / CSS 绝对资源路径',
  category: 'deploy',
  cwe: 'CWE-706',
  severity: 'warning',
  confidence: 'high',
  description: '识别 src/href/url() 以单个 / 开头的静态资源引用。',
  filePatterns: [/\.(html?|css)$/i],
  run({ file }) {
    const pattern =
      file.language === 'css' ? /url\(\s*['"]?\/(?!\/)/i : /\b(?:src|href)\s*=\s*["']\/(?!\/)/i;
    return findMatches(file.content, pattern).map((item) => ({
      line: item.line,
      column: item.column,
      excerpt: item.text.trim().slice(0, 180),
      detail: '资源路径以 / 开头，构建产物部署到子路径后会指向不存在的根资源。',
      suggestion: '改为 ./ 或 import 方式引用，构建配置同步使用 base: ./。',
    }));
  },
};

export const browserRouterRule: AuditRule = {
  id: 'DEP-003',
  title: 'BrowserRouter 缺少 basename',
  category: 'deploy',
  cwe: 'CWE-706',
  severity: 'warning',
  confidence: 'medium',
  description: '静态托管没有服务端重写，BrowserRouter 需要 basename 或改用 HashRouter。',
  filePatterns: [/\.(js|jsx|ts|tsx|vue)$/i],
  run({ file, parsed }) {
    const usesBrowserRouter =
      file.content.includes('BrowserRouter') ||
      (parsed?.imports ?? []).some(
        (item) => item.specifier === 'react-router-dom' && item.symbols.some((symbol) => symbol.name === 'BrowserRouter'),
      );
    if (!usesBrowserRouter) return [];
    if (file.content.includes('basename') || file.content.includes('HashRouter')) return [];
    const importLine = (parsed?.imports ?? []).find((item) => item.specifier === 'react-router-dom')?.line;
    const line = importLine ?? findMatches(file.content, /BrowserRouter/)[0]?.line ?? 1;
    return [
      {
        line,
        excerpt: textAtLine(file.content, line).slice(0, 180),
        detail: 'BrowserRouter 依赖服务端把任意路径回退到 index.html；纯静态托管刷新子路由会 404。',
        suggestion: '改用 HashRouter，或为 BrowserRouter 设置与部署路径一致的 basename，并配置 404 回退。',
      },
    ];
  },
};

export const processEnvRule: AuditRule = {
  id: 'DEP-004',
  title: '浏览器端读取 process.env',
  category: 'deploy',
  cwe: 'CWE-248',
  severity: 'blocker',
  confidence: 'high',
  description: '静态前端不存在 process，除 NODE_ENV 外的 process.env 读取会在运行时抛错。',
  filePatterns: [/\.(js|jsx|ts|tsx|vue)$/i],
  run({ file }) {
    if (!isClientSourcePath(file.path)) return [];
    const hits: RuleHit[] = [];
    for (const item of findMatches(file.content, /process\.env\.([A-Za-z0-9_]+)/)) {
      if (item.match[1] === 'NODE_ENV') continue;
      hits.push({
        line: item.line,
        column: item.column,
        excerpt: item.text.trim().slice(0, 180),
        detail: '静态构建产物在浏览器中没有 process 对象，读取 process.env 会触发 ReferenceError，页面白屏。',
        suggestion: '改用 import.meta.env.VITE_*，并在 .env / 部署平台中声明；禁止把服务端变量带进前端。',
      });
    }
    return hits;
  },
};

export const nodeBuiltinRule: AuditRule = {
  id: 'DEP-005',
  title: '前端引入 Node 内置模块',
  category: 'deploy',
  cwe: 'CWE-706',
  severity: 'blocker',
  confidence: 'high',
  description: '静态前端打包引入 fs/path 等 Node 内置模块，构建或运行时必崩。',
  filePatterns: [/\.(js|jsx|ts|tsx|vue|mjs|cjs)$/i],
  run({ file, parsed }) {
    if (!parsed || !isClientSourcePath(file.path)) return [];
    const hits: RuleHit[] = [];
    for (const item of parsed.imports) {
      const specifier = item.specifier.trim();
      const bare = specifier.startsWith('node:') ? specifier.slice(5) : specifier;
      if (!specifier.startsWith('node:') && !NODE_BUILTINS.has(bare)) continue;
      hits.push({
        line: item.line,
        column: 1,
        excerpt: textAtLine(file.content, item.line).slice(0, 180),
        detail: `前端代码引入 Node 内置模块 “${specifier}”，浏览器环境不存在该模块，构建会失败或运行时崩溃。`,
        suggestion: '把该逻辑移到服务端；前端只通过 HTTP 接口取数据，删除 Node 内置模块引用。',
      });
    }
    return hits;
  },
};

export const localhostEndpointRule: AuditRule = {
  id: 'DEP-006',
  title: '硬编码 localhost 接口',
  category: 'deploy',
  cwe: 'CWE-706',
  severity: 'warning',
  confidence: 'high',
  description: '识别写死 localhost / 127.0.0.1 的接口地址，线上不可达。',
  filePatterns: [/\.(js|jsx|ts|tsx|vue)$/i],
  run({ file }) {
    if (!isClientSourcePath(file.path) || isTestPath(file.path)) return [];
    const pattern = /https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?/i;
    return findMatches(file.content, pattern).map((item) => ({
      line: item.line,
      column: item.column,
      excerpt: item.text.trim().slice(0, 180),
      detail: '接口地址写死为本机回环地址，部署后请求会指向访问者自己的机器，必然失败。',
      suggestion: '改用 import.meta.env.VITE_API_BASE_URL，并在各环境配置真实地址。',
    }));
  },
};

