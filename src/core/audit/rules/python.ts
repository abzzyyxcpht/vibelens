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

const PICKLE_LOAD = /\b(?:pickle|cPickle|_pickle|dill|shelve)\.(?:load|loads|open)\s*\(/;
const YAML_LOAD = /\byaml\.load\s*\(([^)\n]*)\)/;
const TORCH_LOAD = /\btorch\.load\s*\(([^)\n]*)\)/;
const SAFE_YAML_LOADER = /\b(?:SafeLoader|CSafeLoader|BaseLoader|FullLoader)\b/;

/** PY-003：Python 不安全反序列化（pickle / yaml.load / torch.load）。 */
export const pythonDeserializationRule: AuditRule = {
  id: 'PY-003',
  title: 'Python 不安全反序列化',
  category: 'xss',
  cwe: 'CWE-502',
  severity: 'blocker',
  confidence: 'high',
  description: '识别 pickle.load(s)、缺少安全 Loader 的 yaml.load 与未开启 weights_only=True 的 torch.load。',
  filePatterns: [/\.py$/i],
  run({ file }) {
    const hits: RuleHit[] = [];
    const lines = file.content.split(/\r?\n/);
    lines.forEach((line, index) => {
      if (/^\s*#/.test(line)) return;
      if (PICKLE_LOAD.test(line)) {
        hits.push({
          line: index + 1,
          column: Math.max(1, line.search(PICKLE_LOAD) + 1),
          excerpt: line.trim().slice(0, 180),
          detail: 'pickle / dill 反序列化不可信数据时会在加载阶段直接执行任意 Python 代码（CWE-502）。',
          suggestion: '改用 json / msgpack / safetensors 等纯数据格式；若必须加载模型权重，仅接受经签名校验的受控产物。',
        });
        return;
      }
      const yamlMatch = YAML_LOAD.exec(line);
      if (yamlMatch && !SAFE_YAML_LOADER.test(yamlMatch[1] ?? '')) {
        hits.push({
          line: index + 1,
          column: Math.max(1, yamlMatch.index + 1),
          excerpt: line.trim().slice(0, 180),
          detail: 'yaml.load 未指定 SafeLoader 时允许构造任意 Python 对象并触发代码执行。',
          suggestion: '改为 yaml.safe_load(...) 或显式传入 Loader=yaml.SafeLoader。',
        });
        return;
      }
      const torchMatch = TORCH_LOAD.exec(line);
      if (torchMatch && !/weights_only\s*=\s*True/.test(torchMatch[1] ?? '')) {
        hits.push({
          line: index + 1,
          column: Math.max(1, torchMatch.index + 1),
          excerpt: line.trim().slice(0, 180),
          detail: 'torch.load 默认使用 pickle 反序列化，加载外部权重文件可能触发任意代码执行。',
          suggestion: '传入 weights_only=True（torch.load(path, weights_only=True)）或改用 safetensors 格式保存与加载权重。',
        });
      }
    });
    return hits;
  },
};

const TLS_DISABLED = /\b(?:requests|httpx|session)\.[a-z]+\s*\([^\n]*\bverify\s*=\s*False\b/i;
const DEBUG_ENABLED = /\b(?:app|uvicorn)\.run\s*\([^\n]*\bdebug\s*=\s*True\b|^\s*DEBUG\s*=\s*True\b/;

/** PY-004：Python TLS 校验关闭或调试模式硬编码开启。 */
export const pythonUnsafeConfigRule: AuditRule = {
  id: 'PY-004',
  title: 'Python 调试模式或 TLS 校验关闭',
  category: 'deploy',
  cwe: 'CWE-295',
  severity: 'warning',
  confidence: 'high',
  description: '识别 requests/httpx 中 verify=False 跳过证书校验，或服务入口硬编码 debug=True / DEBUG = True。',
  filePatterns: [/\.py$/i],
  run({ file }) {
    const hits: RuleHit[] = [];
    const lines = file.content.split(/\r?\n/);
    lines.forEach((line, index) => {
      if (/^\s*#/.test(line)) return;
      if (TLS_DISABLED.test(line)) {
        hits.push({
          line: index + 1,
          column: Math.max(1, line.search(/verify\s*=\s*False/i) + 1),
          excerpt: line.trim().slice(0, 180),
          detail: 'verify=False 会完全关闭 HTTPS 证书校验，使服务容易遭受中间人攻击并泄露凭证。',
          suggestion: '移除 verify=False 或改为 verify=True；私有证书请通过 verify="/path/to/ca.pem" 指定受信任 CA。',
        });
        return;
      }
      if (DEBUG_ENABLED.test(line)) {
        hits.push({
          line: index + 1,
          column: Math.max(1, line.search(/debug\s*=\s*True/i) + 1),
          excerpt: line.trim().slice(0, 180),
          detail: '硬编码开启调试模式会在异常时暴露堆栈、环境变量，甚至在 Flask 中开放交互式调试器。',
          suggestion: '改为从环境变量读取（如 os.environ.get("APP_DEBUG") == "1"），默认关闭调试模式。',
        });
      }
    });
    return hits;
  },
};
