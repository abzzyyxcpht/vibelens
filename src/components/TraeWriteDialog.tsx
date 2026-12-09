import { useEffect, useState } from 'react';
import type { CompiledArtifact } from '../core/types';
import { OverlayShell } from './OverlayShell';

interface Props {
  artifacts: CompiledArtifact[];
  onClose: () => void;
}

type Mode = 'overwrite' | 'merge';

export function TraeWriteDialog({ artifacts, onClose }: Props) {
  const [items, setItems] = useState<VibelensTraeTarget[] | null>(null);
  const [mode, setMode] = useState<Mode>('overwrite');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VibelensTraeResult | null>(null);

  useEffect(() => {
    const bridge = window.vibelens;
    if (!bridge) {
      setError('桌面伴生能力不可用：请使用 Windows 桌面版写入 .trae/');
      return;
    }
    let alive = true;
    const payload = artifacts.map((artifact) => ({ path: artifact.path, content: artifact.content }));
    setItems(null);
    setError(null);
    void bridge
      .previewTrae(payload)
      .then((preview) => {
        if (alive) setItems(preview.targets);
      })
      .catch((caught) => {
        if (alive) setError(caught instanceof Error ? caught.message : '读取目标目录失败');
      });
    return () => {
      alive = false;
    };
  }, [artifacts]);

  const confirm = async () => {
    const bridge = window.vibelens;
    if (!bridge) return;
    setBusy(true);
    setError(null);
    try {
      const payload = artifacts.map((artifact) => ({ path: artifact.path, content: artifact.content }));
      const written = await bridge.writeTrae(payload, mode);
      setResult(written);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '写入失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <OverlayShell
      title="写入 .trae 契约"
      caption="仅写入当前绑定项目的 .trae/ 目录；写入前展示目标与冲突，不触碰其他文件。"
      wide
      onClose={onClose}
    >
      <div className="trae-write">
        {!result && (
          <div className="trae-write-warn">
            目标项目必须是桌面端绑定的本地目录。写入路径已由主进程校验，只允许 <code>.trae/</code> 下的文件。
          </div>
        )}

        {error && <p className="vl-error">{error}</p>}

        {!result && !items && !error && <p className="blank-note">正在读取目标文件…</p>}

        {!result && items && (
          <>
            <div className="trae-write-list">
              {items.map((item) => (
                <div className="trae-write-item" key={item.path}>
                  <div className="trae-write-head">
                    <code>{item.path}</code>
                    <span className={`trae-write-badge${item.exists ? ' exists' : ''}`}>
                      {item.exists ? '已存在' : '新增'}
                    </span>
                  </div>
                  <pre>{item.content}</pre>
                </div>
              ))}
            </div>

            <div className="trae-write-mode">
              <label>
                <input
                  type="radio"
                  name="trae-write-mode"
                  checked={mode === 'overwrite'}
                  onChange={() => setMode('overwrite')}
                />
                覆盖同名文件
              </label>
              <label>
                <input
                  type="radio"
                  name="trae-write-mode"
                  checked={mode === 'merge'}
                  onChange={() => setMode('merge')}
                />
                合并 Markdown（追加）
              </label>
            </div>

            <div className="trae-write-actions">
              <button className="btn" type="button" onClick={onClose} disabled={busy}>
                取消
              </button>
              <button className="btn primary" type="button" onClick={() => void confirm()} disabled={busy}>
                {busy ? '写入中…' : '确认写入'}
              </button>
            </div>
          </>
        )}

        {result && (
          <div className="trae-write-result">
            <div>
              <b>写入完成</b>
              <p>
                目标：<code>{result.root}</code>
              </p>
            </div>
            <ul>
              {result.written.map((item) => (
                <li key={item.path}>
                  <code>{item.path}</code>
                  <span>{item.merged ? '已合并' : '已覆盖'}</span>
                </li>
              ))}
            </ul>
            {result.errors.length > 0 && (
              <div className="vl-error">
                {result.errors.map((item) => (
                  <p key={item.path}>
                    {item.path}: {item.message}
                  </p>
                ))}
              </div>
            )}
            <div className="trae-write-actions">
              <button className="btn primary" type="button" onClick={onClose}>
                完成
              </button>
            </div>
          </div>
        )}
      </div>
    </OverlayShell>
  );
}
