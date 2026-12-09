import { useAppStore } from '../../state/store';

type CheckStatus = 'pass' | 'risk' | 'unchecked';

interface CheckItem {
  id: string;
  label: string;
  detail: string;
  status: CheckStatus;
}

const STATUS_LABEL: Record<CheckStatus, string> = {
  pass: '通过',
  risk: '存在风险',
  unchecked: '未检查',
};

export function LaunchView() {
  const snapshot = useAppStore((state) => state.healthSnapshot);
  const graph = useAppStore((state) => state.graph);
  const findings = useAppStore((state) => state.findings);
  const supplyStatus = useAppStore((state) => state.supplyStatus);
  const setView = useAppStore((state) => state.setView);
  const setOverlay = useAppStore((state) => state.setOverlay);

  const hollow = findings.filter((item) => item.category === 'hollow').length;
  const blockers = snapshot?.blockers ?? findings.filter((item) => item.severity === 'blocker').length;

  const checks: CheckItem[] = [
    {
      id: 'security',
      label: '安全',
      detail: snapshot
        ? `${snapshot.blockers} 个阻断 · 安全分 ${snapshot.dimensions.security}`
        : '等待健康快照',
      status: !snapshot
        ? 'unchecked'
        : snapshot.blockers === 0 && snapshot.dimensions.security >= 90
          ? 'pass'
          : 'risk',
    },
    {
      id: 'supply',
      label: '供应链',
      detail:
        supplyStatus === 'ready' && snapshot
          ? `${snapshot.supplyBlockers} 个阻断 · 供应链分 ${snapshot.dimensions.supply}`
          : supplyStatus === 'loading'
            ? '核验中'
            : '尚未完成在线核验',
      status:
        supplyStatus === 'ready' && snapshot
          ? snapshot.supplyBlockers === 0 && snapshot.dimensions.supply >= 90
            ? 'pass'
            : 'risk'
          : 'unchecked',
    },
    {
      id: 'deploy',
      label: '部署',
      detail: snapshot ? `部署分 ${snapshot.dimensions.deploy}` : '等待健康快照',
      status: !snapshot ? 'unchecked' : snapshot.dimensions.deploy >= 90 ? 'pass' : 'risk',
    },
    {
      id: 'architecture',
      label: '架构',
      detail: snapshot
        ? `${graph.cycleComponentCount} 组循环 · ${graph.unresolved.length} 个未解析导入`
        : '等待健康快照',
      status:
        !snapshot
          ? 'unchecked'
          : graph.cycleComponentCount === 0 && graph.unresolved.length === 0 && snapshot.dimensions.architecture >= 90
            ? 'pass'
            : 'risk',
    },
    {
      id: 'visual',
      label: '视觉与无障碍',
      detail: snapshot ? `视觉分 ${snapshot.dimensions.visual}` : '等待健康快照',
      status: !snapshot ? 'unchecked' : snapshot.dimensions.visual >= 90 ? 'pass' : 'risk',
    },
    {
      id: 'mobile',
      label: '移动端适配',
      detail: '尚未接入真实移动端视口检查',
      status: 'unchecked',
    },
    {
      id: 'functional',
      label: '基础功能完整性',
      detail: `${hollow} 条空壳 / 业务完整性风险`,
      status: !snapshot ? 'unchecked' : hollow === 0 ? 'pass' : 'risk',
    },
  ];

  const pass = checks.filter((item) => item.status === 'pass').length;
  const risk = checks.filter((item) => item.status === 'risk').length;
  const unchecked = checks.filter((item) => item.status === 'unchecked').length;
  const readiness = snapshot?.readiness ?? null;

  return (
    <div className="view-card launch-view">
      <header className="view-head">
        <div>
          <span className="view-kicker">LAUNCH READINESS</span>
          <h1>发射台</h1>
          <p>上线前的真实检查清单。未检查项不会被当作通过。</p>
        </div>
        <div className="view-actions">
          <button className="btn" type="button" onClick={() => setOverlay('passport')}>
            打开健康护照
          </button>
          <button className="btn primary" type="button" onClick={() => setView('repair')}>
            前往修复
          </button>
        </div>
      </header>

      <div className="launch-summary">
        <div className="launch-score">
          <span>就绪分</span>
          <strong className="mono">{readiness === null ? '—' : readiness}</strong>
          <em>/100</em>
        </div>
        <div className="launch-counters">
          <div>
            <span>通过</span>
            <b className="mono ok">{pass}</b>
          </div>
          <div>
            <span>风险</span>
            <b className="mono danger">{risk}</b>
          </div>
          <div>
            <span>未检查</span>
            <b className="mono">{unchecked}</b>
          </div>
          <div>
            <span>阻断</span>
            <b className="mono danger">{blockers}</b>
          </div>
        </div>
      </div>

      <ul className="launch-checks">
        {checks.map((item) => (
          <li key={item.id}>
            <span className={`launch-status ${item.status}`}>{STATUS_LABEL[item.status]}</span>
            <span className="launch-label">{item.label}</span>
            <span className="launch-detail">{item.detail}</span>
          </li>
        ))}
      </ul>

      <p className="launch-note">
        未检查项不计入通过；供应链与移动端检查需要真实在线数据或视口采集。当前报告只包含已经执行过的检查。
      </p>
    </div>
  );
}
