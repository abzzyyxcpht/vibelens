import type { AuditRule, RuleHit } from '../../types';
import { findMatches, isPlaceholderValue, redact, shannonEntropy } from '../helpers';

const DANGEROUS_CALL =
  /\b(?:eval|exec)\s*\(|\bos\.system\s*\(|\bsubprocess\.(?:run|Popen|call|check_output|check_call)\s*\([^\n]*shell\s*=\s*True/i;

const SECRET_ASSIGNMENT =
  /^\s*((?:[A-Za-z0-9]+[_-])*(?:api[_-]?key|apikey|secret|token|password|passwd|pwd|private[_-]?key)[\w]*)\s*=\s*(['"])([^'"\n]{8,})\2/im;

/** Python 动态执行与命令注入：eval / exec / os.system / subprocess(shell=True)。 */
export const pythonExecutionRule: AuditRule = {
  id: 'PY-001',
  title: 'Python 动态执行与命令注入',
  category: 'xss',
  cwe: 'CWE-95',
  severity: 'blocker',
  confidence: 'high',
  description: '识别 eval / exec / os.system / subprocess(shell=True)，字符串会直接进入解释器或 shell。',
  filePatterns: [/\.py$/i],
  run({ file }) {
    const hits: RuleHit[] = [];
    for (const item of findMatches(file.content, DANGEROUS_CALL)) {
      if (/subprocess|os\.system/i.test(item.text)) {
        hits.push({
          line: item.line,
          column: item.column,
          excerpt: item.text.trim().slice(0, 180),
          detail:
            '通过 shell 执行命令（CWE-78）：一旦拼接外部输入，攻击者可用 ; | $() 注入任意命令，且 shell=True 会继承服务进程权限。',
          suggestion:
            '改为 subprocess.run([...], shell=False, check=True) 并传参数数组；禁止把请求参数拼进命令字符串，必要时用白名单校验。',
        });
        continue;
      }
      hits.push({
        line: item.line,
        column: item.column,
        excerpt: item.text.trim().slice(0, 180),
        detail: 'eval / exec 会把字符串当代码执行（CWE-95）；在 Web 服务中通常等价于远程代码执行入口。',
        suggestion:
          '删除动态执行；配置用 json.loads / ast.literal_eval，分派用显式字典映射函数，禁止把请求数据拼进代码。',
      });
    }
    return hits;
  },
};

/** Python 硬编码密钥：变量名命中凭证语义且赋值长度足够。 */
export const pythonSecretRule: AuditRule = {
  id: 'PY-002',
  title: 'Python 硬编码密钥',
  category: 'secret',
  cwe: 'CWE-798',
  severity: 'blocker',
  confidence: 'high',
  description: '识别 api_key / secret / token / password 等变量被直接赋值为字符串，凭证会进入仓库与服务进程。',
  filePatterns: [/\.py$/i],
  run({ file }) {
    const hits: RuleHit[] = [];
    file.content.split(/\r?\n/).forEach((text, index) => {
      const match = SECRET_ASSIGNMENT.exec(text);
      if (!match) return;
      const value = match[3] ?? '';
      if (isPlaceholderValue(value)) return;
      const entropy = shannonEntropy(value);
      if (entropy < 2.6) return;
      hits.push({
        line: index + 1,
        column: Math.max(1, text.indexOf(value) + 1),
        excerpt: redact(text.trim(), value).slice(0, 180),
        detail: `变量 ${match[1]} 直接赋值明文凭证（长度 ${value.length}，熵 ${entropy.toFixed(2)}），会随仓库与服务镜像扩散。`,
        suggestion:
          '改为 os.environ["SERVICE_API_KEY"] 或配置中心读取；在 .env 中只保留占位符，并立即轮换已提交的凭证。',
        literal: value,
      });
    });
    return hits;
  },
};
