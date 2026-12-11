import { useMemo, useState } from 'react';
import type { SourceFile } from '../core/types';
import { compareSourceLines } from './compareSourceLines';

export function SourceComparison({
  file,
  baseline,
  onClose,
}: {
  file: SourceFile;
  baseline: { name: string; text: string };
  onClose: () => void;
}) {
  const result = useMemo(() => compareSourceLines(baseline.text, file.content), [file, baseline]);
  const [count, setCount] = useState(100);
  return (
    <section className="lens-diff" aria-label="本地源码版本对照">
      <header>
        <h3>版本对照</h3>
        <button className="btn tiny" type="button" onClick={onClose}>
          返回源码
        </button>
      </header>
      <p>
        基准 <b>{baseline.name}</b> → 当前 <b>{file.path}</b>
      </p>
      {result.coarse && <p>差异范围较大，以下按整段替换展示。</p>}
      {!result.changes.length ? (
        <p role="status">两份文件的逐行内容一致。</p>
      ) : (
        <>
          <p>− 基准版本移除的行　 + 当前版本新增的行</p>
          <div className="lens-diff-lines" tabIndex={0}>
            {result.changes.slice(0, count).map((line, index) => (
              <div className={'lens-diff-line ' + line.side} key={index}>
                <span>
                  {line.side === 'before' ? '−' : '+'} {line.number}
                </span>
                <code>{line.text || ' '}</code>
              </div>
            ))}
          </div>
          {result.changes.length > count && (
            <button type="button" className="btn tiny" onClick={() => setCount(count + 100)}>
              继续查看差异（{count} / {result.changes.length} 行）
            </button>
          )}
        </>
      )}
    </section>
  );
}
