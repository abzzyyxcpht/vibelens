import { useRef } from 'react';
import type { ChangeEvent, InputHTMLAttributes } from 'react';
import { SAMPLE_PROJECTS } from '../samples/manifest';
import { useAppStore } from '../state/store';

const directoryProps = { webkitdirectory: '', directory: '' } as unknown as InputHTMLAttributes<HTMLInputElement>;

const LENS_TICKS = Array.from({ length: 48 }, (_, index) => index * 7.5);

export function EmptyWorkspace() {
  const ingestFolder = useAppStore((state) => state.ingestFolder);
  const ingestZip = useAppStore((state) => state.ingestZip);
  const loadSample = useAppStore((state) => state.loadSample);
  const setOverlay = useAppStore((state) => state.setOverlay);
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
    <div className="empty-wrap">
      <div className="empty-art" aria-hidden="true">
        <svg className="lens-svg" viewBox="0 0 800 800">
          <circle cx="400" cy="400" r="352" className="lens-ring faint" />
          <circle cx="400" cy="400" r="300" className="lens-ring" />
          <circle cx="400" cy="400" r="210" className="lens-ring dashed" />
          <circle cx="400" cy="400" r="96" className="lens-ring faint" />
          <line x1="400" y1="30" x2="400" y2="770" className="lens-cross" />
          <line x1="30" y1="400" x2="770" y2="400" className="lens-cross" />
          {LENS_TICKS.map((degrees) => {
            const radians = (degrees * Math.PI) / 180;
            const major = degrees % 45 === 0;
            const inner = major ? 324 : 334;
            return (
              <line
                key={degrees}
                x1={400 + Math.cos(radians) * 344}
                y1={400 + Math.sin(radians) * 344}
                x2={400 + Math.cos(radians) * inner}
                y2={400 + Math.sin(radians) * inner}
                className="lens-tick"
              />
            );
          })}
          <text x="400" y="48" textAnchor="middle" className="lens-text">
            VL / OPTICAL INSPECTION
          </text>
          <text x="400" y="766" textAnchor="middle" className="lens-text">
            LAYER 0 · LOCAL · DETERMINISTIC
          </text>
        </svg>
      </div>

      <div className="empty-card">
        <div className="empty-kicker">VIBELENS / LAYER 0 · LOCAL · ZERO KEY</div>
        <div className="empty-status">
          <span>
            <i />
            LOCAL AST
          </span>
          <span>
            <i />
            ZERO KEY
          </span>
          <span>
            <i />
            OFFLINE READY
          </span>
        </div>
        <h1 className="empty-title">AI 写的代码，上线前先过一遍 X 光</h1>

        <div className="empty-hero">
          <div className="empty-copy">
            <p className="empty-sub">
              找出会让 Demo 崩掉的密钥、注入与部署问题；把修复写成 TRAE 能直接执行的契约。源码不出浏览器，断网可用，
              不需要任何 API Key。
            </p>
            <dl className="empty-spec-list">
              <div>
                <dt>INPUT</dt>
                <dd>文件夹 / ZIP / 公开 GitHub</dd>
              </div>
              <div>
                <dt>OUTPUT</dt>
                <dd>缺陷锚定 · 冲击波 · 契约 ZIP</dd>
              </div>
              <div>
                <dt>LIMIT</dt>
                <dd>400 文件 / 320 KB / 断网可用</dd>
              </div>
            </dl>

            <div className="empty-questions">
              <div className="empty-questions-head">
                <span>THE THREE QUESTIONS</span>
                <span>端侧图谱回答</span>
              </div>
              <ol>
                <li>
                  <b>01</b>
                  <span>问题在哪？</span>
                  <em>文件 / 行号 / CWE</em>
                </li>
                <li>
                  <b>02</b>
                  <span>改动会波及谁？</span>
                  <em>上下游 / 跨层边 / 冻结白名单</em>
                </li>
                <li>
                  <b>03</b>
                  <span>怎么让 TRAE 改？</span>
                  <em>最小 Diff / 修复契约</em>
                </li>
              </ol>
            </div>
          </div>

          <div className="empty-specimen" aria-hidden="true">
            <div className="specimen-head">
              <span>SPECIMEN / 03</span>
              <span className="specimen-tag">XSS-001</span>
            </div>
            <svg className="specimen-svg" viewBox="0 0 320 190">
              <g className="spec-col-heads">
                <text x="51" y="10" textAnchor="middle">
                  UI
                </text>
                <text x="153" y="10" textAnchor="middle">
                  LOGIC
                </text>
                <text x="261" y="10" textAnchor="middle">
                  DATA
                </text>
              </g>
              <g className="spec-col-rules">
                <line x1="10" y1="16" x2="92" y2="16" />
                <line x1="118" y1="16" x2="188" y2="16" />
                <line x1="222" y1="16" x2="300" y2="16" />
              </g>
              <g className="spec-edges">
                <path d="M92 66 C104 66 106 66 118 66" />
                <path d="M92 92 C104 92 106 108 118 108" className="warn" />
                <path d="M92 102 C104 102 106 66 118 66" />
                <path d="M188 66 C204 66 206 66 222 66" className="hot" />
                <path d="M188 108 C204 108 206 108 222 108" />
                <path d="M261 76 C261 86 261 92 261 98" className="cycle" />
              </g>
              <g className="spec-nodes">
                <g className="spec-node target">
                  <rect x="10" y="54" width="82" height="24" />
                  <text x="16" y="69">
                    CommentBoard
                  </text>
                  <text x="86" y="69" textAnchor="end" className="spec-line">
                    :21
                  </text>
                </g>
                <g className="spec-node">
                  <rect x="10" y="88" width="82" height="22" />
                  <text x="16" y="102">
                    ProfileCard
                  </text>
                  <text x="86" y="102" textAnchor="end" className="spec-line">
                    :10
                  </text>
                </g>
                <g className="spec-node">
                  <rect x="118" y="54" width="70" height="24" />
                  <text x="124" y="69">
                    dom.js
                  </text>
                  <text x="182" y="69" textAnchor="end" className="spec-line">
                    :3
                  </text>
                </g>
                <g className="spec-node">
                  <rect x="118" y="96" width="70" height="24" />
                  <text x="124" y="111">
                    analytics
                  </text>
                  <text x="182" y="111" textAnchor="end" className="spec-line">
                    :6
                  </text>
                </g>
                <g className="spec-node">
                  <rect x="222" y="54" width="78" height="24" />
                  <text x="228" y="69">
                    session.js
                  </text>
                  <text x="294" y="69" textAnchor="end" className="spec-line">
                    :10
                  </text>
                </g>
                <g className="spec-node">
                  <rect x="222" y="96" width="78" height="24" />
                  <text x="228" y="111">
                    permissions
                  </text>
                  <text x="294" y="111" textAnchor="end" className="spec-line">
                    :4
                  </text>
                </g>
              </g>
              <circle cx="51" cy="66" r="29" className="spec-blast" />
              <line x1="51" y1="30" x2="51" y2="37" className="spec-cross" />
              <line x1="51" y1="95" x2="51" y2="102" className="spec-cross" />
              <line x1="15" y1="66" x2="22" y2="66" className="spec-cross" />
              <line x1="80" y1="66" x2="87" y2="66" className="spec-cross" />
              <text x="51" y="26" textAnchor="middle" className="spec-blast-label">
                BLAST 51
              </text>
              <text x="160" y="150" textAnchor="middle" className="spec-caption">
                7 files / 5 cross-layer edges · 1 surgical · 8 frozen
              </text>
              <line x1="10" y1="162" x2="310" y2="162" className="spec-rule" />
              <text x="10" y="178" className="spec-foot">
                X-RAY FOCUS
              </text>
              <text x="310" y="178" textAnchor="end" className="spec-foot">
                1 SCC / 3 CYCLE FILES
              </text>
            </svg>
            <div className="specimen-foot">
              <span>UI 6</span>
              <span>LOGIC 2</span>
              <span>DATA 2</span>
              <span>1 SCC</span>
            </div>
          </div>
        </div>

        <div className="demo-cta">
          <div>
            <b>看一次完整闭环</b>
            <span>真实样本 · 端侧解析 · 不写死结果</span>
          </div>
          <button className="btn primary" type="button" onClick={() => void startDemo()}>
            开始演示
          </button>
        </div>

        <div className="pipeline" aria-label="主闭环">
          <div className="pipeline-step">
            <b>01 / AST</b>真实 import / export 依赖图
          </div>
          <div className="pipeline-step">
            <b>02 / ANCHOR</b>缺陷锁到文件与行号
          </div>
          <div className="pipeline-step">
            <b>03 / BLAST</b>上下游冲击波与冻结白名单
          </div>
          <div className="pipeline-step">
            <b>04 / CONTRACT</b>TRAE SOLO 修复契约
          </div>
        </div>

        <div className="route-list">
          <div className="route-row">
            <span className="route-index">01</span>
            <span className="route-text">拖入本地文件夹或 ZIP，源码留在本机</span>
            <div className="route-actions">
              <button className="btn tiny" type="button" onClick={() => folderRef.current?.click()}>
                选择文件夹
              </button>
              <button className="btn tiny" type="button" onClick={() => zipRef.current?.click()}>
                选择 ZIP
              </button>
            </div>
          </div>
          <div className="route-row">
            <span className="route-index">02</span>
            <span className="route-text">读取公开 GitHub 仓库（顶部接入栏，只读）</span>
          </div>
        </div>

        <input ref={folderRef} type="file" multiple hidden {...directoryProps} onChange={onFolder} />
        <input ref={zipRef} type="file" accept=".zip,application/zip" hidden onChange={onZip} />

        <div className="sample-block">
          <div className="sample-block-head">
            <h2>内置翻车样本</h2>
            <span>真实多文件 · 实时解析</span>
          </div>
          <div className="sample-list">
            {SAMPLE_PROJECTS.map((sample, index) => (
              <button
                key={sample.id}
                className="sample-card"
                type="button"
                title={sample.summary}
                onClick={() => void loadSample(sample.id)}
              >
                <span className="sample-index mono">{String(index + 1).padStart(2, '0')}</span>
                <span className="sample-body">
                  <span className="sample-title">{sample.title}</span>
                  <span className="sample-summary">{sample.summary}</span>
                  <span className="sample-meta">
                    <span>{sample.stack}</span>
                    <span>{sample.focus.join(' / ')}</span>
                  </span>
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="sheet-titleblock" aria-hidden="true">
        <div className="sheet-titleblock-head">
          <span>码镜 VibeLens</span>
          <span>VL-0</span>
        </div>
        <dl>
          <div>
            <dt>LAYER</dt>
            <dd>0 / LOCAL</dd>
          </div>
          <div>
            <dt>SHEET</dt>
            <dd>01 / 03</dd>
          </div>
          <div>
            <dt>REV</dt>
            <dd>0.1.0</dd>
          </div>
          <div>
            <dt>DATE</dt>
            <dd>2026-12</dd>
          </div>
        </dl>
      </div>
    </div>
  );
}
