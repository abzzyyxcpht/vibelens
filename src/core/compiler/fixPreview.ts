import type { Finding, SourceFile } from '../types';
import { basename } from '../utils/path';

export interface FixPreview {
  findingId: string;
  ruleId: string;
  file: string;
  title: string;
  rationale: string;
  diff: string;
}

function renderDiff(file: string, lines: string[], lineNumber: number, replacement: string | null): string {
  const line = Math.min(Math.max(1, lineNumber), lines.length);
  const start = Math.max(1, line - 2);
  const end = Math.min(lines.length, line + 2);
  const oldCount = end - start + 1;
  const newCount = oldCount + (replacement === null ? -1 : 0);
  const output = [`--- a/${file}`, `+++ b/${file}`, `@@ -${start},${oldCount} +${start},${newCount} @@`];
  for (let index = start; index <= end; index += 1) {
    const text = lines[index - 1] ?? '';
    if (index === line) {
      output.push(`- ${text}`);
      if (replacement !== null) output.push(`+ ${replacement}`);
    } else {
      output.push(`  ${text}`);
    }
  }
  return output.join('\n');
}

function envNameFor(line: string, fallback: string): string {
  const variable = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=|^\s*([A-Za-z_][\w]*)\s*=/.exec(line);
  const name = (variable?.[1] ?? variable?.[2] ?? fallback).replace(/([a-z0-9])([A-Z])/g, '$1_$2');
  const upper = name.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').toUpperCase();
  return upper || 'SERVICE_SECRET';
}

function secretPreview(finding: Finding, file: SourceFile): FixPreview | null {
  const lines = file.content.split(/\r?\n/);
  const original = lines[finding.line - 1];
  if (!original) return null;
  const isEnvFile = /(^|\/)\.env/i.test(file.path);
  if (isEnvFile) {
    const replaced = original.replace(/=.*$/, '=');
    if (replaced === original) return null;
    return {
      findingId: finding.id,
      ruleId: finding.ruleId,
      file: finding.file,
      title: '密钥改为环境变量占位',
      rationale: '真实值移出仓库，只保留键名；由服务端或构建环境注入，并在服务商控制台轮换已泄露凭证。',
      diff: renderDiff(finding.file, lines, finding.line, replaced),
    };
  }

  const quoted = /(['"`])([^'"`\n]{8,})\1/.exec(original);
  if (!quoted) return null;
  const envName = envNameFor(original, 'SERVICE_SECRET');
  const isPython = /\.py$/i.test(file.path);
  const expression = isPython
    ? `os.environ["${envName}"]`
    : original.includes('process.env')
      ? `process.env.${envName}`
      : `import.meta.env.VITE_${envName}`;
  const replaced = original.replace(quoted[0], expression);
  if (replaced === original) return null;
  return {
    findingId: finding.id,
    ruleId: finding.ruleId,
    file: finding.file,
    title: '硬编码密钥改为环境变量',
    rationale: `前端 / 仓库不再持有明文；${isPython ? '服务端' : '构建期'}通过 ${envName} 注入，运行时读取。`,
    diff: renderDiff(finding.file, lines, finding.line, replaced),
  };
}

function dependencyPreview(finding: Finding, file: SourceFile): FixPreview | null {
  const lines = file.content.split(/\r?\n/);
  const original = lines[finding.line - 1];
  if (!original) return null;
  if (finding.scope.packageFix === 'remove') {
    return {
      findingId: finding.id,
      ruleId: finding.ruleId,
      file: finding.file,
      title: '移除不可信依赖',
      rationale: `${finding.scope.packageName ?? basename(file.path)} 未在公共源核验通过（幻觉包 / 抢注风险），直接移除声明可阻断供应链入口。`,
      diff: renderDiff(finding.file, lines, finding.line, null),
    };
  }

  const target = finding.supply?.safeVersion ?? finding.supply?.latestVersion ?? finding.supply?.resolvedVersion;
  if (!target) return null;
  const jsonLike = /(["'])([~^<>=]*\s*\d[^"']*)\1\s*,?\s*$/.exec(original);
  const pinned = /(==|>=|~=)\s*[\w.+-]+/.exec(original);
  let replaced = original;
  if (jsonLike) replaced = original.replace(jsonLike[0], `"${target}"${/,\s*$/.test(original) ? ',' : ''}`);
  else if (pinned) replaced = original.replace(pinned[0], `${pinned[1]}${target}`);
  if (replaced === original) return null;
  return {
    findingId: finding.id,
    ruleId: finding.ruleId,
    file: finding.file,
    title: `依赖升级到安全版本 ${target}`,
    rationale: `${finding.supply?.packageName ?? '该依赖'} 存在已披露漏洞或被标记为高风险；升级到 ${target} 后重新锁定版本并跑一次构建。`,
    diff: renderDiff(finding.file, lines, finding.line, replaced),
  };
}

function basePathPreview(finding: Finding, file: SourceFile): FixPreview | null {
  if (!/(^|\/)(vite|webpack|next)\.config\.[a-z]+$/i.test(file.path)) return null;
  const lines = file.content.split(/\r?\n/);
  const original = lines[finding.line - 1];
  if (!original) return null;
  const quoted = /(base\s*[:=]\s*)(['"])[^'"]*\2/.exec(original);
  if (!quoted) return null;
  const replaced = original.replace(quoted[0], `${quoted[1]}'./'`);
  return {
    findingId: finding.id,
    ruleId: finding.ruleId,
    file: finding.file,
    title: '静态部署 base 改为相对路径',
    rationale: '仓库子路径部署时绝对 base 会把资源指向域名根，导致白屏；相对 base 同时兼容根路径与子路径。',
    diff: renderDiff(finding.file, lines, finding.line, replaced),
  };
}

function domPreview(finding: Finding, file: SourceFile): FixPreview | null {
  if (!/\.(js|jsx|ts|tsx|vue)$/i.test(file.path)) return null;
  const lines = file.content.split(/\r?\n/);
  const original = lines[finding.line - 1];
  if (!original) return null;
  let replaced: string | null = null;
  if (/\.(innerHTML|outerHTML)\b/.test(original)) {
    replaced = original.replace(/\.(innerHTML|outerHTML)\b/, '.textContent');
  } else if (/insertAdjacentHTML\s*\(/.test(original)) {
    replaced = original.replace(/insertAdjacentHTML\s*\(/, 'insertAdjacentText(');
  }
  if (!replaced || replaced === original) return null;
  return {
    findingId: finding.id,
    ruleId: finding.ruleId,
    file: finding.file,
    title: 'DOM 注入改为文本渲染',
    rationale: '把字符串从 HTML 解析路径切到文本节点，标签与事件属性不再被浏览器执行；如需富文本请先白名单清洗。',
    diff: renderDiff(finding.file, lines, finding.line, replaced),
  };
}

/** 为确定性高频缺陷生成最小修改 Diff；无法安全替换时返回 null，禁止猜测。 */
export function buildFixPreview(finding: Finding, files: SourceFile[]): FixPreview | null {
  const file = files.find((item) => item.path === finding.file);
  if (!file) return null;
  if (finding.scope.kind === 'package' || finding.origin === 'supply' || finding.category === 'dependency') {
    return dependencyPreview(finding, file);
  }
  if (finding.category === 'secret') return secretPreview(finding, file);
  if (finding.ruleId === 'DEP-001' || /base/i.test(finding.title)) {
    const preview = basePathPreview(finding, file);
    if (preview) return preview;
  }
  if (finding.category === 'xss' && /inner|html|DOM/i.test(`${finding.ruleId} ${finding.title}`)) {
    return domPreview(finding, file);
  }
  return null;
}
