import { useMemo, useState } from 'react';
import { LAYER_LABEL, SEVERITY_LABEL } from '../core/types';
import { useAppStore } from '../state/store';
import { CopyButton } from './CopyButton';
import { OverlayShell } from './OverlayShell';

const MAX_LINES = 2000;

export function SourceLensOverlay() {
  const files = useAppStore((state) => state.files);
  const parsed = useAppStore((state) => state.parsed);
  const findings = useAppStore((state) => state.findings);
  const graph = useAppStore((state) => state.graph);
  const selectedPath = useAppStore((state) => state.selectedPath);
  const selectedFindingId = useAppStore((state) => state.selectedFindingId);
  const focusFinding = useAppStore((state) => state.focusFinding);
  const setOverlay = useAppStore((state) => state.setOverlay);
  const [copied, setCopied] = useState(false);

  const currentFinding = findings.find((finding) => finding.id === selectedFindingId) ?? null;
  const path = selectedPath ?? currentFinding?.file ?? null;
  const file = path ? files.find((item) => item.path === path) ?? null : null;
  const parsedFile = path ? parsed.find((item) => item.path === path) ?? null : null;
  const node = path
    ? graph.nodes.find((item) => item.kind === 'file' && item.path === path) ?? null
    : null;
  const fileFindings = useMemo(
    () => (path ? findings.filter((finding) => finding.file === path) : []),
    [findings, path],
  );
  const lines = useMemo(() => (file ? file.content.split('\n') : []), [file]);
  const visible = lines.slice(0, MAX_LINES);
  const riskLines = new Set(fileFindings.map((finding) => finding.line));
  const currentLine = currentFinding?.line ?? null;

  const copyContext = async () => {
    if (!file) return;
    const anchor = currentLine ?? 1;
    const start = Math.max(1, anchor - 6);
    const end = Math.min(lines.length, anchor + 10);
    const excerpt = lines
      .slice(start - 1, end)
      .map((text, index) => String(start + index) + ': ' + text)
      .join('\n');
    const context = [
      '# VibeLens 源码上下文',
      '文件: ' + file.path,
      '行: ' + String(anchor),
      node ? '图层: ' + LAYER_LABEL[node.layer] : '',
      '',
      '```',
      excerpt,
      '```',
      '',
      '## 缺陷',
      ...fileFindings.map(
        (finding) =>
          '- [' +
          finding.severity +
          '] ' +
          finding.ruleId +
          ' ' +
          finding.cwe +
          ' ' +
          finding.title +
          ' @ ' +
          finding.file +
          ':' +
          String(finding.line),
      ),
    ]
      .filter(Boolean)
      .join('\n');
    try {
      await navigator.clipboard.writeText(context);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      setCopied(false);
    }
  };

  return (
    <OverlayShell
      title="源码显微镜"
      caption={path ?? '未选择文件'}
      wide
      onClose={() => setOverlay('none')}
    >
      {!file ? (
        <p className="blank-note">从风险卡片或架构节点打开一个源码文件。</p>
      ) : (
        <div className="source-lens">
          <div className="source-main">
            <div className="source-meta">
              <span>{node ? LAYER_LABEL[node.layer] : '文件'}</span>
              <span>{parsedFile ? parsedFile.loc : lines.length} 行</span>
              <span>{parsedFile ? parsedFile.imports.length : 0} 导入</span>
              <span>{fileFindings.length} 缺陷</span>
              <CopyButton value={path ?? ''} label="复制路径" title="复制完整文件路径" />
            </div>
            <div className="source-code">
              {visible.map((text, index) => {
                const line = index + 1;
                const risk = riskLines.has(line);
                const current = currentLine === line;
                return (
                  <div
                    className={'source-line' + (risk ? ' risk' : '') + (current ? ' current' : '')}
                    key={line}
                  >
                    <span className="source-ln mono">{line}</span>
                    <span className="source-text">{text.length > 0 ? text : ' '}</span>
                  </div>
                );
              })}
            </div>
            {lines.length > MAX_LINES && (
              <p className="source-cut">
                仅显示前 {MAX_LINES} 行，共 {lines.length} 行。
              </p>
            )}
          </div>

          <aside className="source-side">
            <div className="source-actions">
              <button className="btn tiny" type="button" onClick={() => void copyContext()}>
                {copied ? '已复制' : '复制修复上下文'}
              </button>
            </div>

            <div className="source-imports">
              <span className="view-kicker">IMPORTS</span>
              <ul>
                {(parsedFile?.imports ?? []).slice(0, 8).map((item) => (
                  <li key={item.line + '-' + item.specifier}>
                    <code>{item.specifier}</code>
                    <em className="mono">{item.line}</em>
                  </li>
                ))}
                {(parsedFile?.imports.length ?? 0) === 0 && <li className="empty-line">无导入</li>}
              </ul>
            </div>

            <div className="source-findings">
              <span className="view-kicker">FINDINGS / {fileFindings.length}</span>
              {fileFindings.length === 0 ? (
                <p className="empty-line">该文件没有缺陷。</p>
              ) : (
                fileFindings.map((finding) => (
                  <button
                    className="source-finding"
                    key={finding.id}
                    type="button"
                    onClick={() => focusFinding(finding.id, { keepTab: true })}
                  >
                    <span className={'source-sev ' + finding.severity}>
                      {SEVERITY_LABEL[finding.severity]}
                    </span>
                    <b>{finding.title}</b>
                    <em className="mono">
                      {finding.ruleId} · {finding.line}
                    </em>
                  </button>
                ))
              )}
            </div>
          </aside>
        </div>
      )}
    </OverlayShell>
  );
}
