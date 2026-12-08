import type { AuditRule, RuleHit } from '../../types';
import {
  findMatches,
  isPlaceholderValue,
  isTestPath,
  lineAtIndex,
  redact,
  shannonEntropy,
  splitLines,
} from '../helpers';

interface CredentialPattern {
  id: string;
  label: string;
  regex: RegExp;
}

const CREDENTIALS: CredentialPattern[] = [
  { id: 'stripe', label: 'Stripe Live 密钥', regex: /sk_live_[0-9A-Za-z]{16,}/g },
  { id: 'openai', label: 'OpenAI API 密钥', regex: /sk-(?:proj-|live-)?[A-Za-z0-9_-]{24,}/g },
  { id: 'aws', label: 'AWS Access Key', regex: /AKIA[0-9A-Z]{16}/g },
  { id: 'github', label: 'GitHub Token', regex: /gh[pousr]_[A-Za-z0-9]{30,}/g },
  { id: 'google', label: 'Google API Key', regex: /AIza[0-9A-Za-z_-]{35}/g },
  { id: 'slack', label: 'Slack Token', regex: /xox[baprs]-[A-Za-z0-9-]{10,}/g },
  { id: 'supabase', label: 'Supabase Secret Key', regex: /sb_secret_[A-Za-z0-9_-]{16,}/g },
  { id: 'private-key', label: '私钥块', regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g },
];

const GENERIC_ASSIGNMENT =
  /\b(?:[A-Za-z0-9]+[_-])*(api[_-]?key|apikey|secret|client[_-]?secret|access[_-]?token|auth[_-]?token|refresh[_-]?token|password|passwd|pwd|private[_-]?key|service[_-]?role(?:[_-]?key)?)\b\s*[:=]\s*(['"`])([^'"`\n]{12,})\2/gi;

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length < 2) return null;
  const normalized = parts[1].replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  try {
    if (typeof atob !== 'function') return null;
    const binary = atob(padded);
    const json = decodeURIComponent(
      binary
        .split('')
        .map((char) => `%${char.charCodeAt(0).toString(16).padStart(2, '0')}`)
        .join(''),
    );
    const parsed = JSON.parse(json) as unknown;
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export const secretTokenRule: AuditRule = {
  id: 'SEC-001',
  title: '第三方凭证硬编码',
  category: 'secret',
  cwe: 'CWE-798',
  severity: 'blocker',
  confidence: 'high',
  description: '检测常见云服务 / AI 服务凭证模式，凭证会随前端构建产物公开。',
  filePatterns: [/\.(js|jsx|ts|tsx|vue|mjs|cjs|json|html|css|rules|sql)$/i, /(^|\/)\.env/i],
  run({ file }) {
    if (isTestPath(file.path)) return [];
    const hits: RuleHit[] = [];
    const lines = splitLines(file.content);
    lines.forEach((text, index) => {
      for (const credential of CREDENTIALS) {
        credential.regex.lastIndex = 0;
        const match = credential.regex.exec(text);
        if (!match) continue;
        const value = match[0];
        hits.push({
          line: index + 1,
          column: match.index + 1,
          excerpt: redact(text, value).trim().slice(0, 180),
          detail: `检测到 ${credential.label} 明文，长度 ${value.length}，香农熵 ${shannonEntropy(value).toFixed(2)}。前端产物对任何访问者公开。`,
          suggestion: '立即在服务商控制台吊销该凭证；前端只保留公开 anon key，敏感调用移到服务端，并通过服务端环境变量注入。',
          literal: value,
        });
        break;
      }
    });
    return hits;
  },
};

export const highEntropySecretRule: AuditRule = {
  id: 'SEC-002',
  title: '高熵密钥赋值',
  category: 'secret',
  cwe: 'CWE-798',
  severity: 'blocker',
  confidence: 'high',
  description: '按变量名 + 字符串熵识别未使用环境变量的硬编码密钥。',
  filePatterns: [/\.(js|jsx|ts|tsx|vue|mjs|cjs)$/i, /(^|\/)\.env/i],
  run({ file }) {
    if (isTestPath(file.path)) return [];
    const hits: RuleHit[] = [];
    for (const item of findMatches(file.content, GENERIC_ASSIGNMENT)) {
      const value = item.match[3] ?? '';
      if (value.startsWith('eyJ')) continue;
      if (isPlaceholderValue(value)) continue;
      if (!/[A-Za-z]/.test(value)) continue;
      if (!/[0-9]/.test(value) && !/[^A-Za-z0-9]/.test(value)) continue;
      const entropy = shannonEntropy(value);
      if (entropy < 3.5) continue;
      hits.push({
        line: item.line,
        column: item.column,
        excerpt: redact(item.text, value).trim().slice(0, 180),
        detail: `变量 ${item.match[1]} 赋值为高熵字符串（长度 ${value.length}，熵 ${entropy.toFixed(2)}），且未读取环境变量。`,
        suggestion: '删除明文；改用服务端环境变量或构建期注入的公开配置，并在仓库历史中轮换该凭证。',
        literal: value,
      });
    }
    return hits;
  },
};

export const serviceRoleJwtRule: AuditRule = {
  id: 'SEC-003',
  title: 'service_role JWT 进入客户端',
  category: 'secret',
  cwe: 'CWE-798',
  severity: 'blocker',
  confidence: 'high',
  description: '解码 JWT payload，识别绕过行级安全的 Supabase service_role 凭证。',
  filePatterns: [/\.(js|jsx|ts|tsx|mjs|cjs|json|html|vue)$/i],
  run({ file }) {
    const hits: RuleHit[] = [];
    const pattern = /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{0,}/g;
    for (const match of file.content.matchAll(pattern)) {
      const token = match[0];
      const payload = decodeJwtPayload(token);
      if (!payload || payload.role !== 'service_role') continue;
      const line = lineAtIndex(file.content, match.index ?? 0);
      const sourceLine = (file.content.split(/\r?\n/)[line - 1] ?? '').trim();
      hits.push({
        line,
        column: 1,
        excerpt: redact(sourceLine, token).slice(0, 180),
        detail: '解码 JWT 后 role=service_role。该凭证绕过 RLS，等同于数据库管理员权限，却被写入浏览器端代码。',
        suggestion: '立刻吊销 service_role key；前端只能使用 anon key。需要管理权限的写入必须放到服务端函数或边缘函数中。',
        literal: token,
      });
    }
    return hits;
  },
};

export const openSecurityRulesRule: AuditRule = {
  id: 'SEC-004',
  title: 'Firestore 规则对匿名开放',
  category: 'permission',
  cwe: 'CWE-284',
  severity: 'blocker',
  confidence: 'high',
  description: '识别 allow read/write: if true 的开放安全规则。',
  filePatterns: [/\.rules$/i],
  run({ file }) {
    const hits: RuleHit[] = [];
    const pattern = /allow\s+(?:read|write|read\s*,\s*write|write\s*,\s*read)\s*:\s*if\s+true/gi;
    for (const match of file.content.matchAll(pattern)) {
      const line = lineAtIndex(file.content, match.index ?? 0);
      const text = (file.content.split(/\r?\n/)[line - 1] ?? '').trim();
      hits.push({
        line,
        excerpt: text.slice(0, 180),
        detail: '安全规则无条件放行读写，任何拿到项目 ID 的客户端都可直接操作数据。',
        suggestion: '改为基于 request.auth 的最小权限条件，并在 Firebase 模拟器中验证未登录、普通用户、管理员三种身份。',
      });
    }
    return hits;
  },
};

export const openRlsPolicyRule: AuditRule = {
  id: 'SEC-005',
  title: 'RLS 策略恒真',
  category: 'permission',
  cwe: 'CWE-284',
  severity: 'blocker',
  confidence: 'high',
  description: '识别 Supabase / Postgres 中 using (true) 与 with check (true) 的开放策略。',
  filePatterns: [/\.sql$/i],
  run({ file }) {
    const hits: RuleHit[] = [];
    const pattern = /create\s+policy[\s\S]{0,240}?(?:using|with\s+check)\s*\(\s*true\s*\)/gi;
    for (const match of file.content.matchAll(pattern)) {
      const line = lineAtIndex(file.content, match.index ?? 0);
      const text = (file.content.split(/\r?\n/)[line - 1] ?? '').trim();
      hits.push({
        line,
        excerpt: text.slice(0, 180),
        detail: 'RLS 策略条件恒为 true，等同于关闭行级安全，匿名客户端可读写整张表。',
        suggestion: '将策略改为 auth.uid() = user_id 等最小权限条件，并用真实匿名 / 登录 token 验证。',
      });
    }
    return hits;
  },
};

export const clientRoleGateRule: AuditRule = {
  id: 'AUTH-001',
  title: '客户端角色门禁',
  category: 'permission',
  cwe: 'CWE-602',
  severity: 'warning',
  confidence: 'high',
  description: '识别仅凭 localStorage / sessionStorage 中的角色字段做权限判断。',
  filePatterns: [/\.(js|jsx|ts|tsx|vue)$/i],
  run({ file }) {
    if (isTestPath(file.path)) return [];
    const pattern = /(?:local|session)Storage\.(?:getItem|setItem)\(\s*['"`][^'"`]*(?:role|admin|isAdmin|plan|permission)[^'"`]*['"`]/i;
    return findMatches(file.content, pattern).map((item) => ({
      line: item.line,
      column: item.column,
      excerpt: item.text.trim().slice(0, 180),
      detail: '角色 / 权限字段直接存放在浏览器存储，用户可在 DevTools 中任意改写，客户端判断可被绕过。',
      suggestion: '权限判断必须由服务端根据会话签发；前端角色只用于渲染，不得作为访问控制依据。',
    }));
  },
};

export const wildcardCorsRule: AuditRule = {
  id: 'PERM-002',
  title: 'CORS 通配放行',
  category: 'permission',
  cwe: 'CWE-942',
  severity: 'warning',
  confidence: 'high',
  description: '识别 Access-Control-Allow-Origin: * 的配置。',
  filePatterns: [/\.(js|ts|json|toml|yaml|yml)$/i, /\.(config|headers)$/i],
  run({ file }) {
    const pattern = /access-control-allow-origin['"]?\s*[:=]\s*['"]\*['"]/i;
    return findMatches(file.content, pattern).map((item) => ({
      line: item.line,
      column: item.column,
      excerpt: item.text.trim().slice(0, 180),
      detail: '跨域策略允许任意来源读取响应；若同时携带凭证，会造成会话数据泄露。',
      suggestion: '改为显式域名白名单，并确认不与非法的 credentials: include 组合。',
    }));
  },
};


