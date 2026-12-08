import { useAppStore } from '../state/store';
import type { Severity } from '../core/types';

interface CodeSnippetProps {
  path: string;
  line: number;
  severity: Severity;
}

/** 极简纸质代码摘录：目标行浅红 / 浅黄高亮，最多显示 5 行。 */
export function CodeSnippet({ path, line, severity }: CodeSnippetProps) {
  const file = useAppStore((state) => state.files.find((item) => item.path === path));
  if (!file || line < 1) return null;
  const lines = file.content.split(/\r?\n/);
  if (lines.length === 0) return null;
  const start = Math.max(1, Math.min(line - 2, lines.length - 4));
  const end = Math.min(lines.length, start + 4);

  return (
    <div className="vl-snippet" aria-label={`${path} 第 ${line} 行附近的代码`}>
      <div className="vl-snippet-head mono">
        {path}:{line}
      </div>
      <pre className="vl-snippet-body">
        {lines.slice(start - 1, end).map((text, index) => {
          const number = start + index;
          const target = number === line;
          return (
            <div
              key={number}
              className={`vl-snippet-line${target ? ` target ${severity}` : ''}`}
            >
              <span className="vl-snippet-no mono">{number}</span>
              <span className="vl-snippet-code mono">{text.length > 0 ? text : ' '}</span>
            </div>
          );
        })}
      </pre>
    </div>
  );
}
