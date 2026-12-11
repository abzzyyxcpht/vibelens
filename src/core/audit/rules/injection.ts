import type { AuditRule, RuleHit } from '../../types';

const COMMENT_LINE = /^\s*(?:\/\/|#|\/\*|\*)/;
const SQL_VERB = /\b(?:SELECT\b[\s\S]*\bFROM\b|INSERT\s+INTO\b|UPDATE\b[\s\S]*\bSET\b|DELETE\s+FROM\b)/i;
const SQL_TEMPLATE = /`[^`]*\$\{[^}]+\}[^`]*`/;
const SQL_CONCAT = /\b(?:query|execute|raw|Query|Exec|QueryRow)\s*\([^)]*(['"`])[^'"`]+\1\s*\+/;
const SQL_PY_FSTRING = /\bf(?:"[^"]*\{[^}]+\}[^"]*"|'[^']*\{[^}]+\}[^']*')/;
const SQL_PY_FORMAT = /(?:"[^"]+"|'[^']+')\s*(?:\.format\s*\(|%\s*(?:[A-Za-z_(]))/;
const SQL_GO_SPRINTF = /\bfmt\.Sprintf\s*\(\s*["'`][^"'`]*%[svdq][^"'`]*["'`]/;

const REQUEST_INPUT =
  /\b(?:req\.(?:query|params|body)|request\.(?:args|form|values|json|GET|POST|query_params)|r\.URL\.Query\s*\(|c\.(?:Query|Param)\s*\()/;

const PATH_SINK =
  /\b(?:readFile|readFileSync|writeFile|writeFileSync|createReadStream|sendFile|unlink|unlinkSync|path\.join|path\.resolve|os\.path\.join|send_file|os\.ReadFile|os\.Open|filepath\.Join)\s*\(|\bopen\s*\(/;

const PATH_GUARD =
  /\b(?:basename|realpath|realpathSync|resolveSafe|secure_filename|safe_join|filepath\.Base|filepath\.Clean)\b|\.startsWith\s*\(/;

const HTTP_SINK =
  /\b(?:fetch|axios(?:\.(?:get|post|put|delete|patch|request))?|requests\.(?:get|post|put|delete|patch|request)|httpx\.(?:get|post|put|delete|request)|urllib\.request\.urlopen|http\.(?:Get|Post|NewRequest))\s*\(/;

const SSRF_GUARD = /\b(?:ALLOWED_HOSTS|ALLOWLIST|WHITELIST|isAllowedUrl|allowedHosts|allowed_hosts)\b/i;

const FUNC_BOUNDARY = /^\s*(?:export\s+)?(?:async\s+)?(?:function\b|def\b|func\b)/;

/** 只向前回看同函数内最多 radius 行：事后校验无法阻止已发生的路径穿越或 SSRF。 */
function precedingWindow(lines: string[], index: number, radius: number): string {
  const collected: string[] = [lines[index] ?? ''];
  for (let i = index - 1; i >= Math.max(0, index - radius); i -= 1) {
    const line = lines[i] ?? '';
    collected.push(line);
    if (FUNC_BOUNDARY.test(line)) break;
  }
  return collected.join('\n');
}

/** SEC-008：SQL 字符串拼接 / 模板插值注入（JS / TS / Python / Go）。 */
export const sqlInjectionRule: AuditRule = {
  id: 'SEC-008',
  title: 'SQL 字符串拼接注入风险',
  category: 'permission',
  cwe: 'CWE-89',
  severity: 'blocker',
  confidence: 'high',
  description: '识别通过模板插值、字符串拼接、f-string 或 fmt.Sprintf 直接拼入变量的 SQL 语句。',
  filePatterns: [/\.(js|jsx|ts|tsx|mjs|cjs|py|go)$/i],
  run({ file }) {
    const hits: RuleHit[] = [];
    const lines = file.content.split(/\r?\n/);
    lines.forEach((line, index) => {
      if (COMMENT_LINE.test(line)) return;
      if (!SQL_VERB.test(line)) return;
      const matched =
        SQL_TEMPLATE.test(line) ||
        SQL_CONCAT.test(line) ||
        SQL_PY_FSTRING.test(line) ||
        SQL_PY_FORMAT.test(line) ||
        SQL_GO_SPRINTF.test(line);
      if (!matched) return;
      hits.push({
        line: index + 1,
        column: Math.max(1, line.search(/\S/) + 1),
        excerpt: line.trim().slice(0, 180),
        detail: 'SQL 语句直接拼接运行期变量，攻击者可构造引号或布尔条件绕过查询边界并读取或篡改数据库。',
        suggestion:
          '改用参数化查询或 ORM 占位符（如 ? / $1 / :param，Python cursor.execute(sql, (val,))，Go db.Query(sql, val)），禁止把变量拼进 SQL 字符串。',
      });
    });
    return hits;
  },
};

/** SEC-009：服务端路径穿越（直接拼接请求参数读写文件）。 */
export const pathTraversalRule: AuditRule = {
  id: 'SEC-009',
  title: '路径穿越风险（未校验文件边界）',
  category: 'permission',
  cwe: 'CWE-22',
  severity: 'blocker',
  confidence: 'medium',
  description: '识别文件读取 / 路径拼接直接消费请求参数且附近缺少 basename / realpath / 目录前缀校验。',
  filePatterns: [/\.(js|jsx|ts|tsx|mjs|cjs|py|go)$/i],
  run({ file }) {
    const hits: RuleHit[] = [];
    const lines = file.content.split(/\r?\n/);
    lines.forEach((line, index) => {
      if (COMMENT_LINE.test(line)) return;
      if (!PATH_SINK.test(line) || !REQUEST_INPUT.test(line)) return;
      if (PATH_GUARD.test(precedingWindow(lines, index, 5))) return;
      hits.push({
        line: index + 1,
        column: Math.max(1, line.search(PATH_SINK) + 1),
        excerpt: line.trim().slice(0, 180),
        detail: '文件路径直接拼入外部请求参数且缺少目录边界校验，传入 ../ 可越权读取服务器敏感文件。',
        suggestion:
          '先用 path.basename / os.path.basename 收敛文件名，或在 resolve / realpath 后校验目标路径必须以允许根目录前缀开头，否则返回 400 / 403。',
      });
    });
    return hits;
  },
};

/** SEC-010：服务端请求伪造（SSRF）。 */
export const ssrfRule: AuditRule = {
  id: 'SEC-010',
  title: '服务端未校验外部请求（SSRF）',
  category: 'permission',
  cwe: 'CWE-918',
  severity: 'warning',
  confidence: 'medium',
  description: '识别服务端 HTTP 客户端直接把请求参数作为目标 URL 发起出站请求，且附近缺少域名白名单校验。',
  filePatterns: [/\.(js|jsx|ts|tsx|mjs|cjs|py|go)$/i],
  run({ file }) {
    const hits: RuleHit[] = [];
    const lines = file.content.split(/\r?\n/);
    lines.forEach((line, index) => {
      if (COMMENT_LINE.test(line)) return;
      if (!HTTP_SINK.test(line) || !REQUEST_INPUT.test(line)) return;
      if (SSRF_GUARD.test(precedingWindow(lines, index, 5))) return;
      hits.push({
        line: index + 1,
        column: Math.max(1, line.search(HTTP_SINK) + 1),
        excerpt: line.trim().slice(0, 180),
        detail: '服务端直接向请求参数指定的 URL 发起出站请求，可能被用于探测内网端口或云主机元数据地址（169.254.169.254）。',
        suggestion:
          '解析 URL 后仅放行 https 协议与显式域名白名单，并拒绝私网 / 回环 / 链路本地 IP 地址；不要把用户输入直接传给 fetch / requests / http.Get。',
      });
    });
    return hits;
  },
};
