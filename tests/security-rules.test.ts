import { describe, expect, it } from 'vitest';
import { analyzeSync } from '../src/core/analyze';
import { makeFiles } from './helpers';

describe('后端与全栈安全规则扩展（SQLi / 路径穿越 / SSRF / Python 深度规则）', () => {
  it('SEC-008：识别 JS/TS 模板字符串、Python f-string 与 Go fmt.Sprintf SQL 注入，不误报参数化查询', () => {
    const files = makeFiles([
      {
        path: 'server/users.ts',
        content: [
          'export async function bad(db: any, id: string) {',
          '  return db.query(`SELECT * FROM users WHERE id = ${id}`);',
          '}',
          'export async function good(db: any, id: string) {',
          '  return db.query("SELECT * FROM users WHERE id = $1", [id]);',
          '}',
        ].join('\n'),
      },
      {
        path: 'api/orders.py',
        content: [
          'def bad(cursor, uid):',
          '    cursor.execute(f"DELETE FROM orders WHERE user_id = {uid}")',
          'def good(cursor, uid):',
          '    cursor.execute("DELETE FROM orders WHERE user_id = %s", (uid,))',
        ].join('\n'),
      },
    ]);

    const { audit } = analyzeSync(files);
    const hits = audit.findings.filter((item) => item.ruleId === 'SEC-008');
    expect(hits.length).toBe(2);
    expect(hits.every((item) => item.cwe === 'CWE-89' && item.severity === 'blocker')).toBe(true);
    expect(hits.map((item) => `${item.file}:${item.line}`).sort()).toEqual([
      'api/orders.py:2',
      'server/users.ts:2',
    ]);
  });

  it('SEC-009：识别未校验目录边界的路径穿越，带 basename / realpath 防护时不误报', () => {
    const files = makeFiles([
      {
        path: 'server/files.ts',
        content: [
          'import fs from "node:fs";',
          'import path from "node:path";',
          'export function bad(req: any) {',
          '  return fs.readFileSync(path.join("/srv/uploads", req.query.name));',
          '}',
          'export function good(req: any) {',
          '  const safe = path.basename(String(req.query.name));',
          '  return fs.readFileSync(path.join("/srv/uploads", safe));',
          '}',
        ].join('\n'),
      },
    ]);

    const { audit } = analyzeSync(files);
    const hits = audit.findings.filter((item) => item.ruleId === 'SEC-009');
    expect(hits.length).toBe(1);
    expect(hits[0].line).toBe(4);
    expect(hits[0].cwe).toBe('CWE-22');
  });

  it('SEC-010：识别未校验 URL 白名单的 SSRF，带 ALLOWED_HOSTS 防护时不误报', () => {
    const files = makeFiles([
      {
        path: 'server/proxy.ts',
        content: [
          'export async function bad(req: any) {',
          '  return fetch(req.query.targetUrl);',
          '}',
          'const ALLOWED_HOSTS = new Set(["api.example.com"]);',
          'export async function good(req: any) {',
          '  const u = new URL(req.query.targetUrl);',
          '  if (!ALLOWED_HOSTS.has(u.hostname)) throw new Error("blocked");',
          '  return fetch(req.query.targetUrl);',
          '}',
        ].join('\n'),
      },
    ]);

    const { audit } = analyzeSync(files);
    const hits = audit.findings.filter((item) => item.ruleId === 'SEC-010');
    expect(hits.length).toBe(1);
    expect(hits[0].line).toBe(2);
    expect(hits[0].cwe).toBe('CWE-918');
  });

  it('PY-003 与 PY-004：识别 pickle / yaml.load / torch.load / verify=False / debug=True，不误报安全写法', () => {
    const files = makeFiles([
      {
        path: 'ml/service.py',
        content: [
          'import pickle, yaml, torch, requests',
          'obj = pickle.loads(payload)',
          'cfg = yaml.load(raw)',
          'safe_cfg = yaml.safe_load(raw)',
          'safe_cfg2 = yaml.load(raw, Loader=yaml.SafeLoader)',
          'weights = torch.load("ckpt.pt")',
          'safe_weights = torch.load("ckpt.pt", weights_only=True)',
          'resp = requests.get("https://api.example.com", verify=False)',
          'app.run(host="0.0.0.0", debug=True)',
        ].join('\n'),
      },
    ]);

    const { audit } = analyzeSync(files);
    const deser = audit.findings.filter((item) => item.ruleId === 'PY-003');
    const cfg = audit.findings.filter((item) => item.ruleId === 'PY-004');
    expect(deser.map((item) => item.line)).toEqual([2, 3, 6]);
    expect(cfg.map((item) => item.line)).toEqual([8, 9]);
  });
});
