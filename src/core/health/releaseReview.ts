import type { Finding, HealthSnapshot } from '../types';
import { describeParseCoverage, incompleteParse } from './parseCoverage';

export type ReleaseCheckStatus = 'pass' | 'risk' | 'unchecked';
interface ReleaseCheck {
  id: string;
  label: string;
  detail: string;
  status: ReleaseCheckStatus;
}

export function buildReleaseReview(
  snapshot: HealthSnapshot | null,
  findings: Finding[],
  supplyStatus: string,
) {
  const checks: ReleaseCheck[] = [];
  const add = (id: string, label: string, detail: string, covered: boolean, risk: boolean) => {
    checks.push({
      id,
      label,
      detail: snapshot ? detail : '等待本次扫描',
      status: !snapshot ? 'unchecked' : risk ? 'risk' : covered ? 'pass' : 'unchecked',
    });
  };
  const full = snapshot?.preset === 'full';
  const scores = snapshot?.dimensions;
  const verifiedFindings = findings.filter((item) => item.origin !== 'semantic');
  const security = verifiedFindings.filter((item) =>
    ['secret', 'permission', 'xss'].includes(item.category),
  );
  const hollow = verifiedFindings.filter((item) => item.category === 'hollow').length;
  const presetNote = '当前规则集未覆盖完整检查';
  add(
    'security',
    '安全',
    !full && snapshot?.preset !== 'security' && !security.length
      ? presetNote
      : security.length + ' 条凭证、权限与注入发现',
    full || snapshot?.preset === 'security',
    security.some((item) => item.severity === 'blocker') || (scores?.security ?? 100) < 90,
  );
  const auditedSupply = supplyStatus === 'ready' && !snapshot?.supplyDegraded;
  add(
    'supply',
    '供应链',
    auditedSupply
      ? (snapshot?.supplyBlockers ?? 0) + ' 个阻断 · 供应链分 ' + scores?.supply
      : supplyStatus === 'loading'
        ? '正在核验依赖证据'
        : supplyStatus === 'offline'
          ? '在线核验降级，保留已有证据'
          : '未取得在线核验结果',
    auditedSupply,
    Boolean(snapshot?.supplyBlockers) || (auditedSupply && (scores?.supply ?? 100) < 90),
  );
  add(
    'deploy',
    '静态部署',
    snapshot?.preset === 'security' ? presetNote : '部署分 ' + scores?.deploy,
    full || snapshot?.preset === 'deploy-ready',
    (scores?.deploy ?? 100) < 90,
  );
  add(
    'architecture',
    '架构完整性',
    (snapshot?.cycles ?? 0) + ' 组循环 · ' + (snapshot?.unresolved ?? 0) + ' 个未解析导入',
    true,
    Boolean(snapshot?.cycles || snapshot?.unresolved || (scores?.architecture ?? 100) < 90),
  );
  add(
    'visual',
    '视觉与无障碍',
    full ? '静态视觉分 ' + scores?.visual : presetNote,
    full,
    (scores?.visual ?? 100) < 90,
  );
  add('mobile', '移动端实测', '尚未采集真实移动设备视口', false, false);
  add('functional', '基础功能完整性', full ? hollow + ' 条业务完整性发现' : presetNote, full, hollow > 0);
  const partial = snapshot && incompleteParse(snapshot.parseCoverage, snapshot.files);
  if (partial) {
    for (const check of checks) {
      if (check.id === 'supply' || check.id === 'mobile') continue;
      if (check.status === 'pass') check.status = 'unchecked';
      check.detail += ' · 结构检查范围不完整';
    }
  }
  const counts = { pass: 0, risk: 0, unchecked: 0 };
  for (const check of checks) counts[check.status]++;
  const verdict = !snapshot
    ? '正在等待扫描证据'
    : snapshot.blockers
      ? '先处理 ' + snapshot.blockers + ' 项阻断'
      : partial
        ? describeParseCoverage(snapshot.parseCoverage, snapshot.files)
      : counts.risk
        ? '复核 ' + counts.risk + ' 项风险检查'
        : counts.unchecked
          ? '仍有 ' + counts.unchecked + ' 项待核验'
          : '全部检查通过';
  return { checks, counts, verdict };
}
