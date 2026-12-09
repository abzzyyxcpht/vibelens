import { useRef } from 'react';
import type { ChangeEvent, InputHTMLAttributes } from 'react';
import { SAMPLE_PROJECTS } from '../samples/manifest';
import { useAppStore } from '../state/store';
import { BrandMark } from './BrandMark';

const directoryProps = { webkitdirectory: '', directory: '' } as unknown as InputHTMLAttributes<HTMLInputElement>;

export function EmptyWorkspace() {
  const ingestFolder = useAppStore((state) => state.ingestFolder);
  const ingestZip = useAppStore((state) => state.ingestZip);
  const loadSample = useAppStore((state) => state.loadSample);
  const setOverlay = useAppStore((state) => state.setOverlay);
  const bindDesktopProject = useAppStore((state) => state.bindDesktopProject);
  const desktopAvailable = typeof window !== 'undefined' && Boolean(window.vibelens?.isDesktop);
  const folderRef = useRef<HTMLInputElement>(null);
  const zipRef = useRef<HTMLInputElement>(null);

  const startDemo = async () => {
    await loadSample('xss-coupling-lab');
    setOverlay('guide');
  };

  const onFolder = async (event: ChangeEvent<HTMLInputElement>) => {
    const list = event.target.files;
    event.target.value = '';
    if (list && list.length > 0) await ingestFolder(list);
  };

  const onZip = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) await ingestZip(file);
  };

  return (
    <div className="landing-wrap">
      <div className="landing-glow" aria-hidden="true" />
      <div className="landing">
        <div className="edition-strip" aria-hidden="true">
          <span className="mono">VIBELENS / LOCAL-FIRST CODE INTELLIGENCE</span>
          <span className="mono">VOL. 01 · 2026</span>
        </div>
        <section className="landing-hero">
          <div className="landing-copy">
            <span className="landing-eyebrow">AI CODE REVIEW · LOCAL FIRST</span>
            <h1>
              让 AI 写的代码，
              <br />
              <span>安全上线。</span>
            </h1>
            <p className="landing-lead">
              接入你的项目，几分钟内找出密钥、注入、部署与空壳问题；把修复写成 TRAE 能直接执行的契约。源码不出浏览器。
            </p>
            <div className="landing-actions">
              <button className="btn primary" type="button" onClick={() => void startDemo()}>
                载入示例项目
                <span className="btn-arrow" aria-hidden="true">
                  →
                </span>
              </button>
              {desktopAvailable ? (
                <button className="btn" type="button" onClick={() => void bindDesktopProject()}>
                  绑定本地项目
                </button>
              ) : (
                <button className="btn" type="button" onClick={() => folderRef.current?.click()}>
                  导入文件夹
                </button>
              )}
              <button className="btn" type="button" onClick={() => zipRef.current?.click()}>
                ZIP
              </button>
            </div>
            <div className="landing-trust">
              <span>
                <i className="trust-dot ok" />
                端侧解析
              </span>
              <span>
                <i className="trust-dot" />
                零 Key
              </span>
              <span>
                <i className="trust-dot" />
                断网可用
              </span>
              <span>
                <i className="trust-dot" />
                不上传源码
              </span>
              {desktopAvailable && (
                <span>
                  <i className="trust-dot ok" />
                  桌面实时监听
                </span>
              )}
            </div>
          </div>

          <div className="landing-visual" aria-hidden="true">
            <div className="lens-art">
              <svg viewBox="0 0 420 420" fill="none">
                <circle className="lens-orbit" cx="210" cy="210" r="198" />
                <circle className="lens-ticks" cx="210" cy="210" r="176" />
                <circle className="lens-ring" cx="210" cy="210" r="148" />
                <circle className="lens-ring inner" cx="210" cy="210" r="108" />
                <g className="lens-iris" transform="translate(210 210) scale(4.9) translate(-32 -32)">
                  <circle cx="32" cy="32" r="25" />
                  <path d="M56 32 37 40.66M44 52.78 27 40.66M20 52.78 22 32M8 32 27 23.34M20 11.22 37 23.34" />
                  <path className="iris-accent" d="M44 11.22 42 32" />
                </g>
                <path className="lens-axis" d="M210 18v54M210 348v54M18 210h54M348 210h54" />
                <circle className="lens-glint" cx="300" cy="112" r="5" />
                <text className="lens-caption" x="210" y="410" textAnchor="middle">
                  OPTICAL CODE REVIEW · VL/01
                </text>
              </svg>
            </div>
            <div className="preview-card">
              <div className="preview-head">
                <span>实时检查</span>
                <span className="preview-badge">示例视图</span>
              </div>
              <div className="preview-body">
                <svg className="preview-graph" viewBox="0 0 360 190">
                  <g className="preview-edges">
                    <path d="M94 52 C120 52 124 52 150 52" />
                    <path d="M94 80 C120 80 124 52 150 52" />
                    <path d="M234 52 C250 52 254 52 270 52" />
                    <path d="M234 122 C250 122 254 122 270 122" />
                    <path d="M150 92 C150 104 150 108 150 118" />
                  </g>
                  <g className="preview-nodes">
                    <g className="preview-node">
                      <rect x="10" y="38" width="84" height="28" rx="7" />
                      <text x="20" y="56">App.tsx</text>
                    </g>
                    <g className="preview-node">
                      <rect x="10" y="94" width="84" height="28" rx="7" />
                      <text x="20" y="112">ui.tsx</text>
                    </g>
                    <g className="preview-node focus">
                      <rect x="150" y="38" width="84" height="28" rx="7" />
                      <text x="160" y="56">api.ts</text>
                      <circle className="preview-risk" cx="222" cy="46" r="3" />
                    </g>
                    <g className="preview-node">
                      <rect x="150" y="104" width="84" height="28" rx="7" />
                      <text x="160" y="122">auth.ts</text>
                    </g>
                    <g className="preview-node">
                      <rect x="270" y="38" width="76" height="28" rx="7" />
                      <text x="280" y="56">db.ts</text>
                    </g>
                    <g className="preview-node">
                      <rect x="270" y="108" width="76" height="28" rx="7" />
                      <text x="280" y="126">env.ts</text>
                    </g>
                  </g>
                </svg>
                <div className="preview-list">
                  <div className="preview-row">
                    <i className="preview-dot danger" />
                    <div>
                      <b>硬编码密钥</b>
                      <span>secret · CWE-798</span>
                    </div>
                  </div>
                  <div className="preview-row">
                    <i className="preview-dot warn" />
                    <div>
                      <b>DOM 注入</b>
                      <span>xss · CWE-79</span>
                    </div>
                  </div>
                  <div className="preview-row">
                    <i className="preview-dot info" />
                    <div>
                      <b>部署路径错误</b>
                      <span>deploy · CWE-706</span>
                    </div>
                  </div>
                </div>
              </div>
              <div className="preview-foot">
                <span>冲击波 / 冻结白名单 / 最小 Diff</span>
                <span className="preview-line" />
              </div>
            </div>
            <div className="preview-float">
              <span>修复契约</span>
              <strong>TRAE SOLO</strong>
              <em>可执行</em>
            </div>
          </div>
        </section>

        <section className="landing-section">
          <div className="section-head">
            <span className="section-kicker">01 / WHY</span>
            <h2>它回答三个问题</h2>
          </div>
          <div className="feature-grid">
            <article className="feature-card">
              <span className="feature-index">01</span>
              <h3>问题在哪</h3>
              <p>缺陷锚定到文件、行号与 CWE。密钥、注入、部署、空壳与视觉规范一次列清。</p>
            </article>
            <article className="feature-card">
              <span className="feature-index">02</span>
              <h3>改动会波及谁</h3>
              <p>真实 AST 依赖图计算上下游、跨层边与循环依赖，划分手术靶点与冻结白名单。</p>
            </article>
            <article className="feature-card">
              <span className="feature-index">03</span>
              <h3>怎么让 TRAE 改</h3>
              <p>把修复写成最小修改 Diff 与执行边界，生成 TRAE SOLO 可直接执行的修复契约。</p>
            </article>
          </div>
        </section>

        <section className="landing-section">
          <div className="section-head">
            <span className="section-kicker">02 / HOW</span>
            <h2>60 秒闭环</h2>
          </div>
          <ol className="workflow">
            <li>
              <b>01</b>
              <span>接入</span>
              <p>文件夹 / ZIP / GitHub</p>
            </li>
            <li>
              <b>02</b>
              <span>锚定</span>
              <p>文件 / 行号 / CWE</p>
            </li>
            <li>
              <b>03</b>
              <span>冲击波</span>
              <p>波及面 / 靶点 / 冻结</p>
            </li>
            <li>
              <b>04</b>
              <span>契约</span>
              <p>最小 Diff / TRAE 执行</p>
            </li>
          </ol>
        </section>

        <section className="landing-section">
          <div className="section-head">
            <span className="section-kicker">03 / SAMPLES</span>
            <h2>用真实样本试一次</h2>
          </div>
          <div className="landing-samples">
            {SAMPLE_PROJECTS.map((sample, index) => (
              <button
                key={sample.id}
                className="sample-tile"
                type="button"
                title={sample.summary}
                onClick={() => void loadSample(sample.id)}
              >
                <span className="sample-tile-index">{String(index + 1).padStart(2, '0')}</span>
                <h3>{sample.title}</h3>
                <p>{sample.summary}</p>
                <span className="sample-tile-stack">{sample.stack}</span>
                <span className="sample-tile-arrow" aria-hidden="true">
                  →
                </span>
              </button>
            ))}
          </div>
        </section>

        <footer className="landing-footer">
          <span className="footer-brand">
            <BrandMark />
            <span>
              <b>码镜 VibeLens</b>
              <em className="mono">OPTICAL CODE INTELLIGENCE</em>
            </span>
          </span>
          <span>端侧 · 零 Key · 确定性</span>
          <span>源码不出浏览器</span>
        </footer>
      </div>

      <input ref={folderRef} type="file" multiple hidden {...directoryProps} onChange={onFolder} />
      <input ref={zipRef} type="file" accept=".zip,application/zip" hidden onChange={onZip} />
    </div>
  );
}
