import { useEffect, useState } from 'react';
import { useAppStore } from '../state/store';

/** 导览版本号：内容升级后自动重新出现一次，避免旧访客看不到新闭环。 */
export const GUIDE_STORAGE_KEY = 'vibelens.guide.v2';

const DEMO_SAMPLE = 'xss-coupling-lab';
const TOTAL_STEPS = 5;

export function GuideOverlay() {
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);

  const setOverlay = useAppStore((state) => state.setOverlay);
  const setView = useAppStore((state) => state.setView);
  const loadSample = useAppStore((state) => state.loadSample);
  const phase = useAppStore((state) => state.phase);
  const files = useAppStore((state) => state.files);
  const graph = useAppStore((state) => state.graph);
  const findings = useAppStore((state) => state.findings);
  const blast = useAppStore((state) => state.blast);
  const contract = useAppStore((state) => state.contract);
  const checkedIds = useAppStore((state) => state.checkedIds);
  const healthSnapshot = useAppStore((state) => state.healthSnapshot);
  const focusFinding = useAppStore((state) => state.focusFinding);
  const setChecked = useAppStore((state) => state.setChecked);
  const setTab = useAppStore((state) => state.setTab);
  const compileContract = useAppStore((state) => state.compileContract);
  const applySandboxPatch = useAppStore((state) => state.applySandboxPatch);
  const sandboxPatch = useAppStore((state) => state.sandboxPatch);
  const captureHealth = useAppStore((state) => state.captureHealth);

  const ready = phase === 'ready' && files.length > 0;
  const loading = phase === 'ingesting' || phase === 'parsing';
  const fileCount = graph.nodes.filter((node) => node.kind === 'file').length;
  const blockers = findings.filter((finding) => finding.severity === 'blocker');
  const target = blockers.find((finding) => finding.category === 'xss') ?? blockers[0] ?? null;
  const topBlockers = blockers.slice(0, 3);

  // 走到最后一步前预取健康快照，让护照步骤显示真实就绪分，而不是占位文案。
  useEffect(() => {
    if (step === 4 && !healthSnapshot && files.length > 0) {
      void captureHealth({ compare: false });
    }
  }, [step, healthSnapshot, files.length, captureHealth]);

  const finish = () => {
    try {
      localStorage.setItem(GUIDE_STORAGE_KEY, 'done');
    } catch {
      // 隐私模式下 localStorage 不可用，不影响本次导览。
    }
    setOverlay('none');
  };

  const run = async (action: () => void | Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };

  const steps = [
    {
      title: '接入：真实 AST，源码不出浏览器',
      body: loading
        ? '端侧 Worker 正在解析样本，源码不会离开浏览器。'
        : ready
          ? `已载入 ${files.length} 个文件 / ${fileCount} 个源码节点 / ${graph.edges.length} 条依赖边，端侧 Worker 解析完成。`
          : '载入一个真实的多文件样本：端侧 Worker 解析 import、路由、DOM 注入点与循环依赖。',
      action: loading ? '解析中' : ready ? '下一步' : '载入演示样本',
      enabled: !loading,
      run: async () => {
        if (!ready) await loadSample(DEMO_SAMPLE);
        setStep(1);
      },
    },
    {
      title: '锚定：缺陷锁到文件、行号与 CWE',
      body: target
        ? `${target.ruleId} · ${target.cwe} · ${target.file}:${target.line} ${target.title}。点击后画布进入 X 光聚焦。`
        : '先载入样本，才能锚定第一条阻断缺陷。',
      action: target ? '在画布中定位' : '请先载入样本',
      enabled: target !== null,
      run: () => {
        if (!target) return;
        setView('architecture');
        focusFinding(target.id);
        setStep(2);
      },
    },
    {
      title: '冲击波：改动会波及谁',
      body: blast
        ? `影响 ${blast.metrics.affectedFiles} 个文件 / ${blast.metrics.affectedLoc} 行；跨层边 ${blast.metrics.crossLayerEdges} 条；${blast.surgicalTargets.length} 个手术靶点，${blast.frozenWhitelist.length} 个冻结文件。`
        : '选中缺陷后，实时计算上下游波及面与冻结白名单。',
      action: '勾选 3 条阻断',
      enabled: blast !== null && topBlockers.length > 0,
      run: () => {
        setChecked(
          topBlockers.map((finding) => finding.id),
          true,
        );
        setTab('contract');
        setStep(3);
      },
    },
    {
      title: '契约：写成 TRAE 能直接执行的规范',
      body: contract
        ? `已生成 ${contract.artifacts.length} 个产物：${contract.specPath}、${contract.rulesPath}${contract.skillPath ? `、${contract.skillPath}` : ''}。手术靶点 ${contract.summary.targets} 个，冻结 ${contract.summary.frozen} 个。`
        : `已勾选 ${checkedIds.length} 条缺陷。编译为纯函数，不调用模型，断网也能生成最小修改 Diff。`,
      action: contract ? '下一步' : '编译 TRAE SOLO 契约',
      enabled: checkedIds.length > 0 || contract !== null,
      run: () => {
        if (!contract) compileContract();
        setStep(4);
      },
    },
    {
      title: '复检与护照：验证修复并给出上线结论',
      body: sandboxPatch
        ? `沙盒试修已修补 ${sandboxPatch.applied.length} 处并完成真实 AST 复扫，当前就绪分 ${healthSnapshot?.readiness ?? '—'} / 100 · 阻断 ${healthSnapshot?.blockers ?? '—'} · 冻结文件零改动。`
        : healthSnapshot
          ? `就绪分 ${healthSnapshot.readiness} / 100 · 阻断 ${healthSnapshot.blockers} · 五维雷达。可直接点击「沙盒试修并复检」查看实时分值跃升与冻结哈希验证，或打开上线护照。`
          : '生成五维就绪分、上线建议与可导出的健康护照。',
      action: sandboxPatch ? '打开上线护照' : contract ? '沙盒试修并复检' : '打开上线护照',
      enabled: true,
      run: async () => {
        if (!sandboxPatch && contract) {
          await applySandboxPatch();
          return;
        }
        if (!healthSnapshot) await captureHealth({ compare: false });
        setOverlay('passport');
      },
    },
  ];

  const current = steps[step];
  const close = () => finish();

  return (
    <aside className="vl-guide" role="dialog" aria-label="60 秒闭环演示">
      <header>
        <span className="vl-guide-eyebrow">
          60 秒闭环 · {step + 1} / {TOTAL_STEPS}
        </span>
        <button className="vl-guide-close" type="button" aria-label="关闭演示" onClick={close}>
          ×
        </button>
      </header>
      <div className="vl-guide-body" key={step}>
        <h3>{current.title}</h3>
        <p>{current.body}</p>
      </div>
      <div className="vl-guide-progress" aria-hidden="true">
        <span style={{ width: `${((step + 1) / TOTAL_STEPS) * 100}%` }} />
      </div>
      <footer>
        <div className="vl-guide-dots" aria-hidden="true">
          {steps.map((item, index) => (
            <span key={item.title} className={index === step ? 'on' : ''} />
          ))}
        </div>
        {step > 0 && (
          <button className="btn quiet tiny" type="button" onClick={() => setStep(step - 1)}>
            上一步
          </button>
        )}
        <button className="btn quiet tiny" type="button" onClick={close}>
          跳过
        </button>
        <button className="btn primary tiny" type="button" disabled={busy || !current.enabled} onClick={() => void run(current.run)}>
          {busy ? '处理中' : current.action}
        </button>
      </footer>
    </aside>
  );
}
