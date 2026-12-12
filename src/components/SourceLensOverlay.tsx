import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { MAX_FILE_BYTES } from '../core/ingest/fileFilter';
import { SourceComparison } from './SourceComparison';
import { LAYER_LABEL, SEVERITY_LABEL } from '../core/types';
import type { Finding, SourceFile } from '../core/types';
import { useAppStore } from '../state/store';
import { CopyButton } from './CopyButton';
import { Icon } from './icons';
import { OverlayShell } from './OverlayShell';
import { directFileLinks, findSourceLines, linePage, makeFileTree, sourceTokens } from './sourceReader';
import type { FileBranch } from './sourceReader';
import '../styles/source-reader.css';

function Directory({
  branch,
  path,
  search,
  onFile,
}: {
  branch: FileBranch;
  path: string;
  search: boolean;
  onFile: (path: string) => void;
}) {
  return (
    <>
      {branch.folders.map((folder) => (
        <details
          className="lens-folder"
          key={folder.path}
          open={search || path.startsWith(folder.path + '/')}
        >
          <summary>{folder.name}</summary>
          <Directory branch={folder} path={path} search={search} onFile={onFile} />
        </details>
      ))}
      {branch.files.map((file) => (
        <button
          type="button"
          className="lens-file"
          key={file}
          title={file}
          aria-current={file === path ? 'true' : undefined}
          onClick={() => onFile(file)}
        >
          <Icon name="file" size={14} />
          <span>{file.split('/').pop()}</span>
        </button>
      ))}
    </>
  );
}

const SourceText = memo(function SourceText({
  text,
  language,
}: {
  text: string;
  language: SourceFile['language'];
}) {
  return (
    <span className="source-text">
      {text
        ? sourceTokens(text, language).map((part, index) =>
            part.kind ? (
              <span key={index} className={'syntax-' + part.kind}>
                {part.text}
              </span>
            ) : (
              part.text
            ),
          )
        : ' '}
    </span>
  );
});

function CodeReader({
  file,
  fileFindings,
  initialLine,
  onNavigate,
  onFiles,
  onSelectRisk,
}: {
  file: SourceFile;
  fileFindings: Finding[];
  initialLine: number;
  onNavigate: (path: string, line?: number) => void;
  onFiles: () => void;
  onSelectRisk: (finding: Finding) => void;
}) {
  const graph = useAppStore((state) => state.graph);
  const setOverlay = useAppStore((state) => state.setOverlay);
  const setView = useAppStore((state) => state.setView);
  const selectedId = useAppStore((state) => state.selectedFindingId);
  const sandboxPatch = useAppStore((state) => state.sandboxPatch);
  const parsedFile = useAppStore((state) => state.parsed.find((item) => item.path === file.path));
  const sandboxOriginal = useMemo(
    () => sandboxPatch?.originalFiles.find((item) => item.path === file.path) ?? null,
    [sandboxPatch, file.path],
  );
  const node = graph.nodes.find((item) => item.kind === 'file' && item.path === file.path);
  const lines = useMemo(() => file.content.split(/\r?\n/), [file]);
  const [line, setLine] = useState(Math.max(1, Math.min(initialLine, lines.length)));
  const [search, setSearch] = useState('');
  const [side, setSide] = useState<'risk' | 'links' | 'imports'>('risk');
  const [mobileContext, setMobileContext] = useState(false);
  const code = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const compareInput = useRef<HTMLInputElement>(null);
  const readRequest = useRef(0);
  const [baseline, setBaseline] = useState<{ name: string; text: string } | null>(null);
  const [compareNotice, setCompareNotice] = useState('');
  async function loadComparison(source: File | undefined) {
    if (!source) return;
    const request = ++readRequest.current;
    if (source.size > MAX_FILE_BYTES) {
      setCompareNotice('请选择小于或等于 ' + MAX_FILE_BYTES / 1024 + ' KB 的文本文件。');
      return;
    }
    setCompareNotice('正在读取本地文件…');
    try {
      const text = await source.text();
      if (request !== readRequest.current) return;
      if (text.includes('\u0000')) {
        setCompareNotice('该文件包含二进制内容，请选择文本版本。');
        return;
      }
      setBaseline({ name: source.name, text });
      setCompareNotice('');
    } catch {
      if (request === readRequest.current)
        setCompareNotice('读取失败，请重新选择可访问的本地文本文件。');
    }
  }
  const hits = useMemo(() => findSourceLines(lines, search), [lines, search]);
  const riskAt = useMemo(() => {
    const map = new Map<number, Finding>();
    for (const item of fileFindings)
      if (!map.has(item.line) || item.severity === 'blocker') map.set(item.line, item);
    return map;
  }, [fileFindings]);
  const activeRisk =
    fileFindings.find((f) => f.id === selectedId && f.line === line) ?? riskAt.get(line);
  const links = useMemo(() => directFileLinks(graph, file.path), [graph, file]);
  const { start, end } = linePage(line, lines.length);
  const context = useMemo(() => {
    const first = Math.max(1, line - 6);
    const excerpt = lines.slice(first - 1, line + 10).map((text, i) => first + i + ': ' + text);
    return [
      '# VibeLens 源码上下文',
      file.path + ':' + line,
      node ? LAYER_LABEL[node.layer] : '',
      ...excerpt,
      ...fileFindings.map(
        (f) =>
          f.ruleId +
          ' · ' +
          f.cwe +
          ' · ' +
          SEVERITY_LABEL[f.severity] +
          ' · ' +
          f.title +
          ' @ ' +
          f.file +
          ':' +
          f.line,
      ),
    ]
      .filter(Boolean)
      .join('\n');
  }, [file.path, fileFindings, line, lines, node]);
  const go = (value: number) => {
    setLine(Math.max(1, Math.min(lines.length, value)));
    setMobileContext(false);
    setBaseline(null);
  };
  const moveHit = (forward: boolean) => {
    if (!hits.length) return;
    const next = forward
      ? (hits.find((hit) => hit > line) ?? hits[0])
      : ([...hits].reverse().find((hit) => hit < line) ?? hits[hits.length - 1]);
    go(next);
  };
  useEffect(() => {
    const viewport = code.current;
    const selected = viewport?.querySelector<HTMLElement>('[data-active="true"]');
    if (!viewport || !selected) return;
    const top = selected.offsetTop - viewport.scrollTop;
    if (top < 0 || top + selected.offsetHeight > viewport.clientHeight) {
      viewport.scrollTop = selected.offsetTop - (viewport.clientHeight - selected.offsetHeight) / 2;
    }
  }, [line, start, mobileContext]);

  return (
    <div
      className={'lens-reading' + (mobileContext ? ' show-context' : '')}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
          if (baseline) return;
          e.preventDefault();
          setMobileContext(false);
          searchRef.current?.focus();
          searchRef.current?.select();
        }
      }}
    >
      <div className="lens-document">
        <div className="lens-filename">
          <Icon name="file" />
          <b title={file.path}>{file.path}</b>
          <CopyButton value={file.path} label="" title="复制完整文件路径" />
        </div>
        <input
          type="file"
          hidden
          ref={compareInput}
          aria-label="选择本地对照文件"
          onChange={(e) => {
            const selected = e.target.files?.[0];
            e.target.value = '';
            void loadComparison(selected);
          }}
        />
        {compareNotice && (
          <p className="lens-notice" role="status">
            {compareNotice}
          </p>
        )}
        {baseline ? (
          <SourceComparison file={file} baseline={baseline} onClose={() => setBaseline(null)} />
        ) : (
          <>
            <div className="lens-tools">
              <button type="button" className="btn tiny lens-mobile" onClick={onFiles}>
                目录
              </button>
              <div className="lens-find">
                <Icon name="search" size={14} />
                <input
                  ref={searchRef}
                  type="search"
                  value={search}
                  placeholder="查找文本或 :行号"
                  aria-label="在当前文件中查找文本或行号"
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      moveHit(!e.shiftKey);
                    }
                  }}
                />
              </div>
              {search && (
                <div className="lens-hit-controls">
                  <span role="status">{hits.length ? hits.length + ' 行' : '无匹配'}</span>
                  <button
                    type="button"
                    aria-label="上一个匹配行"
                    disabled={!hits.length}
                    onClick={() => moveHit(false)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label="下一个匹配行"
                    disabled={!hits.length}
                    onClick={() => moveHit(true)}
                  >
                    ↓
                  </button>
                </div>
              )}
              {sandboxOriginal && sandboxOriginal.content !== file.content && (
                <button
                  type="button"
                  className="btn tiny"
                  onClick={() => {
                    setCompareNotice('');
                    setBaseline({ name: `${file.path}（试修前）`, text: sandboxOriginal.content });
                  }}
                >
                  对照试修前
                </button>
              )}
              <button
                type="button"
                className="btn tiny"
                onClick={() => {
                  useAppStore.getState().focusNode(file.path);
                  setOverlay('capsule');
                }}
              >
                TRAE 上下文包
              </button>
              <button
                type="button"
                className="btn tiny lens-mobile"
                onClick={() => setMobileContext(true)}
              >
                上下文
              </button>
            </div>
            <div
              className="source-code lens-code"
              ref={code}
              tabIndex={0}
              aria-label="代码阅读区域，使用上下方向键移动选中行"
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  setLine(Math.max(1, Math.min(lines.length, line + (e.key === 'ArrowDown' ? 1 : -1))));
                }
              }}
            >
              {lines.slice(start - 1, end).map((text, index) => {
                const number = start + index;
                const risk = riskAt.get(number);
                return (
                  <div
                    key={number}
                    data-active={line === number}
                    className={'source-line lens-line' + (line === number ? ' current' : '')}
                  >
                    <button
                      type="button"
                      className={'source-ln mono' + (risk ? ' marked ' + risk.severity : '')}
                      tabIndex={-1}
                      title={risk?.title ?? '选择此行'}
                      aria-label={'选择第 ' + number + ' 行'}
                      onClick={() => {
                        if (risk) {
                          onSelectRisk(risk);
                          setSide('risk');
                        }
                        setLine(number);
                        code.current?.focus({ preventScroll: true });
                      }}
                    >
                      {number}
                    </button>
                    <SourceText text={text} language={file.language} />
                  </div>
                );
              })}
            </div>
            <div className="lens-foot">
              <span>{node ? LAYER_LABEL[node.layer] : file.language.toUpperCase()}</span>
              <span>
                第 {line} / {lines.length} 行
              </span>
              {(start > 1 || end < lines.length) && (
                <>
                  <button type="button" disabled={start <= 1} onClick={() => go(start - 1)}>
                    上一段
                  </button>
                  <button type="button" disabled={end >= lines.length} onClick={() => go(end + 1)}>
                    下一段
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => compareInput.current?.click()}
                title="选择本地基准文件，与当前源码逐行对照"
              >
                对照文件
              </button>
              {activeRisk && (
                <button
                  type="button"
                  onClick={() => {
                    onSelectRisk(activeRisk);
                    setView('risks');
                    setOverlay('none');
                  }}
                >
                  查看风险详情
                </button>
              )}
              <CopyButton value={context} label="复制上下文" title="复制修复上下文" />
            </div>
          </>
        )}
      </div>
      <aside className="lens-context">
        <div className="lens-context-tabs" aria-label="源码上下文视图">
          {(
            [
              ['risk', '风险'],
              ['links', '引用'],
              ['imports', '导入'],
            ] as const
          ).map(([id, label]) => (
            <button type="button" key={id} aria-pressed={side === id} onClick={() => setSide(id)}>
              {label}
            </button>
          ))}
          <button type="button" className="lens-mobile" onClick={() => setMobileContext(false)}>
            返回代码
          </button>
        </div>
        <div className="lens-context-scroll">
          {side === 'risk' && (
            <>
              <h3>
                本文件风险 <small>{fileFindings.length}</small>
              </h3>
              {fileFindings.length === 0 && <p>当前扫描未在本文件记录风险。</p>}
              {fileFindings.map((f) => (
                <button
                  type="button"
                  className="lens-reference"
                  key={f.id}
                  onClick={() => {
                    onSelectRisk(f);
                    go(Math.max(1, Math.min(lines.length, f.line)));
                  }}
                >
                  <span className={'lens-risk-label ' + f.severity}>
                    {SEVERITY_LABEL[f.severity]} <em>L{f.line}</em>
                  </span>
                  <strong>{f.title}</strong>
                  {f.origin === 'semantic' && <span className="inbox-ai">AI 建议 · 待核实</span>}
                  <small>{f.ruleId}</small>
                </button>
              ))}
            </>
          )}
          {side === 'links' && (
            <>
              {(['importer', 'dependency'] as const).map((dir) => {
                const items = links.filter((link) => link.direction === dir);
                return (
                  <section key={dir}>
                    <h3>
                      {dir === 'importer' ? '引用本文件' : '本文件引用'} <small>{items.length}</small>
                    </h3>
                    {!items.length && <p>没有直接文件引用。</p>}
                    {items.map((item) => (
                      <button
                        type="button"
                        className="lens-reference"
                        key={item.path + item.line}
                        onClick={() => onNavigate(item.path, dir === 'importer' ? item.line : 1)}
                      >
                        <b>{item.path}</b>
                        {dir === 'importer' && <small>引用位置 L{item.line}</small>}
                      </button>
                    ))}
                  </section>
                );
              })}
            </>
          )}
          {side === 'imports' && (
            <>
              <h3>
                导入声明 <small>{parsedFile?.imports.length ?? 0}</small>
              </h3>
              {!parsedFile?.imports.length && <p>未解析到导入声明。</p>}
              {parsedFile?.imports.map((item, index) => (
                <button
                  type="button"
                  className="lens-reference"
                  key={index}
                  onClick={() => go(item.line)}
                >
                  <b>{item.specifier}</b>
                  <small>L{item.line}</small>
                </button>
              ))}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}

export function SourceLensOverlay() {
  const files = useAppStore((state) => state.files);
  const findings = useAppStore((state) => state.findings);
  const selectedPath = useAppStore((state) => state.selectedPath);
  const override = useAppStore((state) => state.sourcePathOverride);
  const overrideLine = useAppStore((state) => state.sourceLineOverride);
  const selectedFindingId = useAppStore((state) => state.selectedFindingId);
  const focusFinding = useAppStore((state) => state.focusFinding);
  const focusNode = useAppStore((state) => state.focusNode);
  const setOverlay = useAppStore((state) => state.setOverlay);
  const currentFinding = findings.find((item) => item.id === selectedFindingId);
  const [opened, setOpened] = useState(() => {
    const path = override ?? selectedPath ?? currentFinding?.file ?? files[0]?.path ?? '';
    return {
      path,
      line: (override && overrideLine) || (currentFinding?.file === path ? currentFinding.line : 1),
    };
  });
  useEffect(() => {
    if (override && overrideLine) setOpened({ path: override, line: overrideLine });
  }, [override, overrideLine]);
  const [query, setQuery] = useState('');
  const [showFiles, setShowFiles] = useState(false);
  const file = files.find((item) => item.path === opened.path);
  const paths = useMemo(() => files.map((item) => item.path), [files]);
  const tree = useMemo(() => makeFileTree(paths, query), [paths, query]);
  const fileFindings = useMemo(
    () => findings.filter((item) => item.file === opened.path).sort((a, b) => a.line - b.line),
    [findings, opened.path],
  );
  function openFile(path: string, line = 1) {
    focusNode(path);
    setOpened({ path, line });
    setShowFiles(false);
  }
  return (
    <OverlayShell title="源码显微镜" wide flush onClose={() => setOverlay('none')}>
      <div className={'source-lens lens-workspace' + (showFiles || !file ? ' show-files' : '')}>
        <aside className="lens-tree-panel">
          <h3>
            <Icon name="layers" /> 项目文件 <small>{files.length}</small>
          </h3>
          <input
            className="text-input"
            type="search"
            aria-label="筛选文件路径"
            placeholder="筛选文件路径"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="lens-tree-scroll">
            {!tree.folders.length && !tree.files.length ? (
              <p>没有匹配的文件。</p>
            ) : (
              <Directory
                branch={tree}
                path={opened.path}
                search={Boolean(query.trim())}
                onFile={openFile}
              />
            )}
          </div>
          {file && (
            <button type="button" className="btn tiny lens-mobile" onClick={() => setShowFiles(false)}>
              返回代码
            </button>
          )}
        </aside>
        {file ? (
          <CodeReader
            key={file.path + ':' + opened.line}
            file={file}
            initialLine={opened.line}
            fileFindings={fileFindings}
            onFiles={() => setShowFiles(true)}
            onNavigate={openFile}
            onSelectRisk={(f) => focusFinding(f.id, { keepTab: true })}
          />
        ) : (
          <p className="blank-note">
            {opened.path ? '该证据没有对应的本地源码文件。' : '接入项目后即可浏览文件。'}
          </p>
        )}
      </div>
    </OverlayShell>
  );
}
