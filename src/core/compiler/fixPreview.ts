import type { Finding, SourceFile } from '../types';
import { basename } from '../utils/path';

export interface LinePatch {
  line: number;
  original: string;
  replacement: string | null;
}

export interface FixPreview {
  findingId: string;
  ruleId: string;
  file: string;
  title: string;
  rationale: string;
  diff: string;
  patch: LinePatch;
}

export interface AppliedPatch {
  findingId: string;
  ruleId: string;
  file: string;
  line: number;
  title: string;
}

export interface SkippedPatch {
  findingId: string;
  ruleId: string;
  file: string;
  reason: string;
}

export interface PatchApplicationResult {
  files: SourceFile[];
  applied: AppliedPatch[];
  skipped: SkippedPatch[];
  touchedPaths: string[];
}

/** Keep terminators in each physical line, including mixed CRLF/LF and a missing final newline. */
function physicalLines(content: string): string[] {
  return content.match(/[^\n]*\n|[^\n]+$/g) ?? [];
}

function renderDiff(file: SourceFile, patch: LinePatch): string {
  const rows = physicalLines(file.content);
  const index = patch.line - 1;
  const start = Math.max(0, index - 3);
  const end = Math.min(rows.length, index + 4);
  const added = end - start - (patch.replacement === null ? 1 : 0);
  const diffPath = (prefix: string) => {
    const path = prefix + file.path;
    return /[\s"\\]/.test(path) ? JSON.stringify(path) : path;
  };
  const output = [
    '--- ' + diffPath('a/'), '+++ ' + diffPath('b/'),
    `@@ -${start + 1},${end - start} +${added ? start + 1 : start},${added} @@`,
  ];
  const row = (prefix: string, raw: string) => {
    output.push(prefix + raw.replace(/\n$/, ''));
    if (!raw.endsWith('\n')) output.push('\\ No newline at end of file');
  };
  for (let i = start; i < end; i++) {
    if (i !== index) row(' ', rows[i]);
    else {
      row('-', rows[i]);
      if (patch.replacement !== null) row('+', patch.replacement + (rows[i].match(/\r?\n$/)?.[0] ?? ''));
    }
  }
  return output.join('\n') + '\n';
}

function makePreview(
  finding: Finding,
  file: SourceFile,
  lines: string[],
  title: string,
  rationale: string,
  replacement: string | null,
): FixPreview | null {
  const original = lines[finding.line - 1];
  if (original === undefined || replacement === original) return null;
  return {
    findingId: finding.id,
    ruleId: finding.ruleId,
    file: finding.file,
    title,
    rationale,
    diff: renderDiff(file, { line: finding.line, original, replacement }),
    patch: { line: finding.line, original, replacement },
  };
}

function envNameFor(line: string, fallback: string): string {
  const variable =
    /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=|^\s*([A-Za-z_][\w]*)\s*(?::=|=)/.exec(line);
  const name = (variable?.[1] ?? variable?.[2] ?? fallback).replace(/([a-z0-9])([A-Z])/g, '$1_$2');
  const upper = name.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').toUpperCase();
  return upper || 'SERVICE_SECRET';
}

function secretPreview(finding: Finding, file: SourceFile, lines: string[]): FixPreview | null {
  const original = lines[finding.line - 1];
  if (!original) return null;
  if (finding.ruleId === 'GO-002' && /InsecureSkipVerify\s*:\s*true/.test(original)) {
    const replaced = original.replace(/InsecureSkipVerify\s*:\s*true/, 'InsecureSkipVerify: false');
    return makePreview(
      finding,
      file,
      lines,
      '恢复 Go TLS 证书校验',
      '关闭 InsecureSkipVerify 跳过开关，确保 HTTPS 客户端校验证书与主机名。',
      replaced,
    );
  }
  const isEnvFile = /(^|\/)\.env/i.test(file.path);
  if (isEnvFile) {
    const replaced = original.replace(/=.*$/, '=');
    return makePreview(
      finding,
      file,
      lines,
      '密钥改为环境变量占位',
      '真实值移出仓库，只保留键名；由服务端或构建环境注入，并在服务商控制台轮换已泄露凭证。',
      replaced,
    );
  }

  const isPython = /\.py$/i.test(file.path) && /^import\s+os\s*(?:,|#|$)/m.test(file.content);
  const isGo = /\.go$/i.test(file.path) && /^\s*(?:import\s+)?"os"\s*$/m.test(file.content) && !/^\s*const\b/.test(original);
  // Environment access must already be available on the server side. Browser variables are public.
  if (!isPython && !isGo) return null;
  const quoted = [...original.matchAll(/(['"`])([^'"`\n]{8,})\1/g)].find(match => match[2] === finding.scope.literal);
  if (!quoted) return null;
  const envName = envNameFor(original, 'SERVICE_SECRET');
  const expression = isPython
    ? `os.environ["${envName}"]`
    : `os.Getenv("${envName}")`;
  const replaced = original.replace(quoted[0], expression);
  return makePreview(
    finding,
    file,
    lines,
    '硬编码密钥改为环境变量',
    `由服务端设置 ${envName}，并轮换已暴露的凭证。`,
    replaced,
  );
}

function dependencyPreview(finding: Finding, file: SourceFile, lines: string[]): FixPreview | null {
  const original = lines[finding.line - 1];
  if (!original) return null;
  const packageName = finding.scope.packageName ?? finding.supply?.packageName;
  if (!packageName) return null;
  if (basename(file.path).toLowerCase() === 'package.json') {
    const declared = /^\s*"([^"]+)"\s*:\s*"[^"]+"\s*,?\s*$/.exec(original);
    if (declared?.[1] !== packageName) return null;
    if (finding.scope.packageFix === 'remove') {
      try {
        JSON.parse(lines.filter((_, index) => index !== finding.line - 1).join('\n'));
      } catch {
        return null; // Removing this entry requires an additional comma or structural edit.
      }
    }
  } else if (!original.trimStart().replace(/^require\s+/, '').startsWith(packageName)) return null;
  if (finding.scope.packageFix === 'remove') {
    return makePreview(
      finding,
      file,
      lines,
      '移除不可信依赖',
      `${finding.scope.packageName ?? basename(file.path)} 未在公共源核验通过（幻觉包 / 抢注风险），直接移除声明可阻断供应链入口。`,
      null,
    );
  }

  const target = finding.supply?.safeVersion;
  if (!target) return null;
  const jsonLike = /(["'])([~^<>=]*\s*\d[^"']*)\1\s*,?\s*$/.exec(original);
  const pinned = /(==|>=|~=)\s*[\w.+-]+/.exec(original);
  const goVersion = /\bv\d+\.\d+\.\d+[^\s]*/.exec(original);
  let replaced = original;
  if (jsonLike) replaced = original.replace(jsonLike[0], `"${target}"${/,\s*$/.test(original) ? ',' : ''}`);
  else if (pinned) replaced = original.replace(pinned[0], `${pinned[1]}${target}`);
  else if (goVersion && basename(file.path).toLowerCase() === 'go.mod') {
    const formatted = target.startsWith('v') ? target : `v${target}`;
    replaced = original.replace(goVersion[0], formatted);
  }
  return makePreview(
    finding,
    file,
    lines,
    `依赖升级到安全版本 ${target}`,
    `${finding.supply?.packageName ?? '该依赖'} 存在已披露漏洞或被标记为高风险；升级到 ${target} 后重新锁定版本并跑一次构建。`,
    replaced,
  );
}

function deployPreview(finding: Finding, file: SourceFile, lines: string[]): FixPreview | null {
  const original = lines[finding.line - 1];
  if (!original) return null;

  if (finding.ruleId === 'DEP-001' && /(^|\/)(vite|webpack|next)\.config\.[a-z]+$/i.test(file.path)) {
    const quoted = /(base\s*[:=]\s*)(['"])[^'"]*\2/.exec(original);
    if (!quoted) return null;
    return makePreview(
      finding,
      file,
      lines,
      '静态部署 base 改为相对路径',
      '仓库子路径部署时绝对 base 会把资源指向域名根，导致白屏；相对 base 同时兼容根路径与子路径。',
      original.replace(quoted[0], `${quoted[1]}'./'`),
    );
  }

  if (finding.ruleId === 'DEP-002' && /\.html?$/i.test(file.path)) {
    const replaced = original.replace(/(\b(?:src|href)\s*=\s*["'])\/(?!\/)/gi, '$1./');
    return makePreview(
      finding,
      file,
      lines,
      'HTML 绝对静态路径改为相对路径',
      '子路径托管（如 GitHub Pages）下 / 开头的静态资源会 404；改为 ./ 相对路径即可兼容任意子路径。',
      replaced,
    );
  }

  if (finding.ruleId === 'DEP-004') {
    const variables = [...original.matchAll(/\bprocess\.env\.([A-Za-z_][\w]*)/g)].map(match => match[1]);
    if (variables.some(name => !/^(VITE_|PUBLIC_|API_URL$|API_BASE_URL$)/.test(name) ||
      /SECRET|TOKEN|PASSWORD|CREDENTIAL|PRIVATE|KEY/i.test(name))) return null;
    const replaced = original.replace(/\bprocess\.env\.([A-Za-z_][\w]*)/g, (_m, name: string) =>
      name.startsWith('VITE_') ? `import.meta.env.${name}` : `import.meta.env.VITE_${name}`,
    );
    return makePreview(
      finding,
      file,
      lines,
      '客户端环境变量改用 import.meta.env',
      '浏览器打包环境中 process.env 未定义会触发白屏；改为 Vite 静态注入的 import.meta.env。',
      replaced,
    );
  }

  if (finding.ruleId === 'PY-004') {
    if (/\bverify\s*=\s*False\b/i.test(original)) {
      return makePreview(
        finding,
        file,
        lines,
        '恢复 Python HTTPS 证书校验',
        '将 verify=False 改为 verify=True，避免中间人攻击与凭证泄露。',
        original.replace(/\bverify\s*=\s*False\b/i, 'verify=True'),
      );
    }
    if (/\bdebug\s*=\s*True\b/.test(original)) {
      return makePreview(
        finding,
        file,
        lines,
        '关闭硬编码调试模式',
        '将默认 debug 改为 False，避免生产异常暴露堆栈与调试器。',
        original.replace(/\bdebug\s*=\s*True\b/, 'debug=False'),
      );
    }
    if (/^\s*DEBUG\s*=\s*True\b/.test(original)) {
      return makePreview(
        finding,
        file,
        lines,
        '关闭全局 DEBUG 开关',
        '改为默认 False（需要调试时从环境变量读取），防止线上暴露调试信息。',
        original.replace(/DEBUG\s*=\s*True/, 'DEBUG = False'),
      );
    }
  }

  return null;
}

function xssPreview(finding: Finding, file: SourceFile, lines: string[]): FixPreview | null {
  const original = lines[finding.line - 1];
  if (!original) return null;

  if (finding.ruleId === 'PY-003') {
    if (/\byaml\.load\s*\(/.test(original)) {
      return makePreview(
        finding,
        file,
        lines,
        'yaml.load 改为 yaml.safe_load',
        'safe_load 只解析基础 YAML 数据结构，彻底阻断反序列化代码执行（CWE-502）。',
        original.replace(/\byaml\.load\s*\(/, 'yaml.safe_load('),
      );
    }
    const torch = /\btorch\.load\s*\(([^)\n]+)\)/.exec(original);
    if (torch && !/weights_only\s*=/.test(torch[1])) {
      return makePreview(
        finding,
        file,
        lines,
        'torch.load 显式开启 weights_only=True',
        '限制反序列化范围仅加载张量权重，避免恶意模型文件执行任意代码。',
        original.replace(torch[0], `torch.load(${torch[1].trim()}, weights_only=True)`),
      );
    }
    return null;
  }

  if (!/\.(js|jsx|ts|tsx|vue|html?)$/i.test(file.path)) return null;

  if (finding.ruleId === 'XSS-001') {
    const jsxSelfClosing =
      /<([A-Za-z][\w.-]*)([^>]*?)\s+dangerouslySetInnerHTML=\{\{\s*__html\s*:\s*([^}]+?)\s*\}\}\s*\/>/.exec(original);
    if (jsxSelfClosing) {
      const tag = jsxSelfClosing[1];
      const attrs = jsxSelfClosing[2];
      const expr = jsxSelfClosing[3].trim();
      const replaced = original.replace(jsxSelfClosing[0], `<${tag}${attrs}>{${expr}}</${tag}>`);
      return makePreview(
        finding,
        file,
        lines,
        'dangerouslySetInnerHTML 改为受控文本渲染',
        '移除原始 HTML 注入属性，改为 React 自动转义的子节点表达式；若确需富文本须先经白名单清洗器处理。',
        replaced,
      );
    }
    if (/\.vue$/i.test(file.path) && /\bv-html\s*=/.test(original)) {
      return makePreview(
        finding,
        file,
        lines,
        'Vue v-html 改为受控 v-text 渲染',
        '将原始 HTML 指令 v-html 替换为自动转义的 v-text，阻断模板注入风险（CWE-79）。',
        original.replace(/\bv-html(\s*=)/, 'v-text$1'),
      );
    }
  }

  if (finding.ruleId === 'XSS-002' || /inner|html|DOM/i.test(`${finding.ruleId} ${finding.title}`)) {
    if (/\.vue$/i.test(file.path) && /\bv-html\s*=/.test(original)) {
      return makePreview(
        finding,
        file,
        lines,
        'Vue v-html 改为受控 v-text 渲染',
        '将原始 HTML 指令 v-html 替换为自动转义的 v-text，阻断模板注入风险（CWE-79）。',
        original.replace(/\bv-html(\s*=)/, 'v-text$1'),
      );
    }
    if (/\.(innerHTML|outerHTML)\b/.test(original)) {
      return makePreview(
        finding,
        file,
        lines,
        'DOM 注入改为文本渲染',
        '把字符串从 HTML 解析路径切到 textContent 文本节点，标签与事件属性不再被浏览器执行。',
        original.replace(/\.(innerHTML|outerHTML)\b/, '.textContent'),
      );
    }
    if (/insertAdjacentHTML\s*\(/.test(original)) {
      return makePreview(
        finding,
        file,
        lines,
        'insertAdjacentHTML 改为纯文本插入',
        '改为 insertAdjacentText，消除基于 HTML 解析的 DOM XSS 注入面。',
        original.replace(/insertAdjacentHTML\s*\(/, 'insertAdjacentText('),
      );
    }
  }

  if (finding.ruleId === 'XSS-004' && /postMessage\s*\([^)]*,\s*(['"])\*\1/.test(original)) {
    const replaced = original.replace(/(postMessage\s*\([^)]*,\s*)(['"])\*\2/, '$1window.location.origin');
    return makePreview(
      finding,
      file,
      lines,
      'postMessage 收敛目标源为当前同源',
      '将通配目标源 "*" 替换为 window.location.origin，防止跨源窗口截获消息载荷。',
      replaced,
    );
  }

  if (finding.ruleId === 'XSS-005' && /target\s*=\s*(['"])_blank\1/i.test(original)) {
    let replaced: string;
    if (/\brel\s*=\s*(['"])([^'"]*)\1/i.test(original)) {
      replaced = original.replace(/\brel\s*=\s*(['"])([^'"]*)\1/i, (_m, q: string, val: string) => {
        const tokens = new Set(val.split(/\s+/).filter(Boolean));
        tokens.add('noopener');
        tokens.add('noreferrer');
        return `rel=${q}${[...tokens].join(' ')}${q}`;
      });
    } else {
      replaced = original.replace(
        /(target\s*=\s*(['"])_blank\2)/i,
        '$1 rel="noopener noreferrer"',
      );
    }
    return makePreview(
      finding,
      file,
      lines,
      '新窗口链接补齐 rel="noopener noreferrer"',
      '阻断新标签页通过 window.opener 反向操纵原页面（CWE-1022）。',
      replaced,
    );
  }

  if (finding.ruleId === 'XSS-007' && /javascript\s*:/i.test(original)) {
    const replaced = original.replace(/(['"`])\s*javascript:[^'"`]*\1/i, '"#blocked-javascript-url"');
    return makePreview(
      finding,
      file,
      lines,
      '阻断 javascript: 伪协议链接',
      '移除可执行脚本的伪协议 href，改由显式事件处理器与白名单 URL 校验接管。',
      replaced,
    );
  }

  return null;
}

/** 为确定性高频缺陷生成最小修改 Diff 与结构化补丁；无法安全替换时返回 null，禁止猜测。 */
export function buildFixPreview(finding: Finding, files: SourceFile[]): FixPreview | null {
  if (finding.origin === 'semantic') return null;
  const file = files.find((item) => item.path === finding.file);
  if (!file) return null;
  const lines = file.content.split(/\r?\n/);

  if (finding.scope.kind === 'package' || finding.origin === 'supply' || finding.category === 'dependency') {
    return dependencyPreview(finding, file, lines);
  }
  if (finding.category === 'secret') return secretPreview(finding, file, lines);
  if (finding.category === 'deploy' || finding.ruleId === 'DEP-001' || finding.ruleId === 'PY-004') {
    const preview = deployPreview(finding, file, lines);
    if (preview) return preview;
  }
  if (finding.category === 'xss' || finding.ruleId === 'PY-003') {
    return xssPreview(finding, file, lines);
  }
  return null;
}

/**
 * 纯函数：严格按手术靶点白名单应用确定性行补丁。
 * 冻结文件及白名单外的文件绝不写入；原行与补丁不逐字一致时安全跳过。
 */
export function applyFixPreviews(
  files: SourceFile[],
  previews: FixPreview[],
  allowedPaths: Set<string>,
): PatchApplicationResult {
  const applied: AppliedPatch[] = [];
  const skipped: SkippedPatch[] = [];
  const byFile = new Map<string, FixPreview[]>();

  // 按文件、行号、规则 ID 确定性排序并去重同行冲突。
  const sorted = [...previews].sort(
    (a, b) => a.file.localeCompare(b.file) || a.patch.line - b.patch.line || a.ruleId.localeCompare(b.ruleId),
  );
  const seenLine = new Set<string>();

  for (const preview of sorted) {
    if (!allowedPaths.has(preview.file)) {
      skipped.push({
        findingId: preview.findingId,
        ruleId: preview.ruleId,
        file: preview.file,
        reason: '不在手术靶点白名单内，已按冻结边界拒绝',
      });
      continue;
    }
    const lineKey = `${preview.file}:${preview.patch.line}`;
    if (seenLine.has(lineKey)) {
      skipped.push({
        findingId: preview.findingId,
        ruleId: preview.ruleId,
        file: preview.file,
        reason: '同一行已存在优先补丁，跳过重复改写',
      });
      continue;
    }
    seenLine.add(lineKey);
    const list = byFile.get(preview.file) ?? [];
    list.push(preview);
    byFile.set(preview.file, list);
  }

  const encoder = new TextEncoder();
  const touchedPaths: string[] = [];

  const nextFiles = files.map((file) => {
    const patches = byFile.get(file.path);
    if (!patches || patches.length === 0) return file;

    const lines = physicalLines(file.content);
    let changed = false;

    // 倒序应用（行号从大到小），删除行不会导致更早行号偏移。
    const descending = [...patches].sort((a, b) => b.patch.line - a.patch.line);
    for (const preview of descending) {
      const idx = preview.patch.line - 1;
      if (idx < 0 || idx >= lines.length || lines[idx].replace(/\r?\n$/, '') !== preview.patch.original) {
        skipped.push({
          findingId: preview.findingId,
          ruleId: preview.ruleId,
          file: preview.file,
          reason: '源码行内容已变更，未盲目覆盖',
        });
        continue;
      }
      if (preview.patch.replacement === null) lines.splice(idx, 1);
      else lines[idx] = preview.patch.replacement + (lines[idx].match(/\r?\n$/)?.[0] ?? '');
      changed = true;
      applied.push({
        findingId: preview.findingId,
        ruleId: preview.ruleId,
        file: preview.file,
        line: preview.patch.line,
        title: preview.title,
      });
    }

    if (!changed) return file;
    touchedPaths.push(file.path);
    const content = lines.join('');
    return {
      ...file,
      content,
      bytes: encoder.encode(content).length,
    };
  });

  applied.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.ruleId.localeCompare(b.ruleId));
  skipped.sort((a, b) => a.file.localeCompare(b.file) || a.ruleId.localeCompare(b.ruleId));
  touchedPaths.sort();

  return { files: nextFiles, applied, skipped, touchedPaths };
}
