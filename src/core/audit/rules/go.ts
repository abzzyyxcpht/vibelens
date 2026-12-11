import type { AuditRule, RuleHit } from '../../types';
import { isPlaceholderValue, redact, shannonEntropy } from '../helpers';

const SHELL_EXEC =
  /\bexec\.Command(?:Context)?\s*\([^)\n]*["'](?:sh|bash|zsh|cmd(?:\.exe)?|powershell)["']\s*,\s*["'](?:-c|\/[cC])["']/;
const RAW_TEMPLATE_HTML = /\btemplate\.HTML\s*\(/;
const INSECURE_TLS = /\bInsecureSkipVerify\s*:\s*true\b/;
const GO_SECRET_ASSIGN =
  /\b((?:[A-Za-z0-9]+[_])?(?:apiKey|api_key|secret|secretKey|token|password|passwd|privateKey)[\w]*)\s*(?::=|=)\s*"([^"\n]{8,})"/i;

/** GO-001：Go Shell 命令注入与未转义 template.HTML 注入。 */
export const goCommandRule: AuditRule = {
  id: 'GO-001',
  title: 'Go Shell 命令执行与模板注入',
  category: 'xss',
  cwe: 'CWE-78',
  severity: 'blocker',
  confidence: 'high',
  description: '识别 exec.Command 调用 sh -c / cmd /C 拼接命令，以及 template.HTML 绕过 html/template 自动转义。',
  filePatterns: [/\.go$/i],
  run({ file }) {
    const hits: RuleHit[] = [];
    const lines = file.content.split(/\r?\n/);
    lines.forEach((line, index) => {
      if (/^\s*\/\//.test(line)) return;
      if (SHELL_EXEC.test(line)) {
        hits.push({
          line: index + 1,
          column: Math.max(1, line.search(SHELL_EXEC) + 1),
          excerpt: line.trim().slice(0, 180),
          detail: '通过 sh -c / cmd /C 启动子进程会由 shell 解析元字符，外部输入拼入命令字符串会触发命令注入（CWE-78）。',
          suggestion: '改为 exec.Command("binary", arg1, arg2) 直接传参，避免经由 shell 解释器；必要时对参数做白名单校验。',
        });
        return;
      }
      if (RAW_TEMPLATE_HTML.test(line)) {
        hits.push({
          line: index + 1,
          column: Math.max(1, line.search(RAW_TEMPLATE_HTML) + 1),
          excerpt: line.trim().slice(0, 180),
          detail: 'template.HTML 会告知 html/template 跳过转义，若内容含用户输入会直接导致 XSS（CWE-79）。',
          suggestion: '删除 template.HTML 包装，直接传入 string 让 html/template 自动转义；富文本须先经 bluemonday 等白名单清洗。',
        });
      }
    });
    return hits;
  },
};

/** GO-002：Go TLS 校验绕过（InsecureSkipVerify）与硬编码密钥。 */
export const goTlsSecretRule: AuditRule = {
  id: 'GO-002',
  title: 'Go TLS 证书校验绕过或硬编码密钥',
  category: 'secret',
  cwe: 'CWE-295',
  severity: 'blocker',
  confidence: 'high',
  description: '识别 tls.Config{InsecureSkipVerify: true} 跳过证书验证，以及 Go 源码中明文高熵密钥赋值。',
  filePatterns: [/\.go$/i],
  run({ file }) {
    const hits: RuleHit[] = [];
    const lines = file.content.split(/\r?\n/);
    lines.forEach((line, index) => {
      if (/^\s*\/\//.test(line)) return;
      if (INSECURE_TLS.test(line)) {
        hits.push({
          line: index + 1,
          column: Math.max(1, line.search(INSECURE_TLS) + 1),
          excerpt: line.trim().slice(0, 180),
          detail: 'InsecureSkipVerify: true 会完全跳过 TLS 服务端证书与主机名校验，使连接暴露在中间人攻击下。',
          suggestion: '移除 InsecureSkipVerify: true；若连接内网自签名证书，应加载 RootCAs 证书池校验。',
        });
        return;
      }
      const match = GO_SECRET_ASSIGN.exec(line);
      if (!match) return;
      const value = match[2] ?? '';
      if (isPlaceholderValue(value)) return;
      const entropy = shannonEntropy(value);
      if (entropy < 2.6) return;
      hits.push({
        line: index + 1,
        column: Math.max(1, line.indexOf(value) + 1),
        excerpt: redact(line.trim(), value).slice(0, 180),
        detail: `变量 ${match[1]} 在 Go 源码中直接硬编码高熵凭证（长度 ${value.length}，熵 ${entropy.toFixed(2)}），会编译进二进制与仓库历史。`,
        suggestion: '改为 os.Getenv("SERVICE_SECRET") 或密钥管理服务读取，并立即轮换已泄露凭证。',
        literal: value,
      });
    });
    return hits;
  },
};
