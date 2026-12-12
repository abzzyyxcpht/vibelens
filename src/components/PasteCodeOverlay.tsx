import { useMemo, useRef, useState } from 'react';
import {
  buildSnippetRawFile,
  defaultSnippetPath,
  detectSnippetLanguage,
  languageForSnippetPath,
  normalizeSnippetPath,
  validateSnippet,
  SNIPPET_LANGUAGES,
  SNIPPET_PRESETS,
  type SnippetLanguage,
  type SnippetSamplePreset,
} from '../core/ingest/snippet';
import { loadSampleRawFiles } from '../samples';
import { useAppStore } from '../state/store';
import { OverlayShell } from './OverlayShell';

export function PasteCodeOverlay({ recheck = false }: { recheck?: boolean }) {
  const setOverlay = useAppStore((state) => state.setOverlay);
  const ingestSnippet = useAppStore((state) => state.ingestSnippet);

  const initialFile = useAppStore(state => recheck ? state.files[0] : undefined);
  const [code, setCode] = useState(initialFile?.content ?? '');
  const [choice, setChoice] = useState<SnippetLanguage | 'auto'>('auto');
  const [customPath, setCustomPath] = useState(initialFile?.path ?? '');
  const [busy, setBusy] = useState<'sample' | 'submit' | null>(null);
  const [notice, setNotice] = useState('');
  const editor = useRef<HTMLTextAreaElement>(null);

  const lineCount = useMemo(() => (code ? code.split(/\r?\n/).length : 0), [code]);
  const suggested = useMemo(() => languageForSnippetPath(customPath) ?? detectSnippetLanguage(code), [customPath, code]);
  const language = choice === 'auto' ? suggested : choice;
  const displayPath = useMemo(() => {
    try { return normalizeSnippetPath(customPath, language); }
    catch { return customPath; }
  }, [customPath, language]);

  const handleCodeChange = (next: string) => {
    setCode(next);
    setNotice('');
  };

  const applyPreset = async (preset: SnippetSamplePreset) => {
    setBusy('sample');
    setNotice('');
    try {
      const files = await loadSampleRawFiles(preset.sampleId);
      const target = files.find((item) => item.path === preset.filePath);
      if (!target) {
        setNotice('未能载入该示例片段');
        return;
      }
      setChoice('auto');
      setCustomPath(preset.filePath);
      setCode(target.content);
    } catch {
      setNotice('示例文件载入失败。可以重试，或直接粘贴代码。');
    } finally {
      setBusy(null);
      editor.current?.focus();
    }
  };

  const submit = async () => {
    if (!code.trim() || busy) return;
    setBusy('submit');
    setNotice('');
    try {
      const raw = buildSnippetRawFile(code, language, customPath);
      const invalid = validateSnippet(raw, language);
      if (invalid) { setNotice(invalid); return; }
      await ingestSnippet(raw.path, raw.content, recheck);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '片段分析未完成，请重试。');
    } finally {
      setBusy(null);
    }
  };

  return (
    <OverlayShell
      title={recheck ? '复检修复后的片段' : '粘贴代码片段快检'}
      caption={recheck ? '保留契约中的文件路径，粘贴修改后的代码以核验修复结果。' :
        '在本机创建单文件工作区，查看规则发现与源码证据。支持 Ctrl / ⌘ + Enter 分析。'}
      initialFocus=".paste-editor"
      wide
      onClose={() => setOverlay('none')}
    >
      <div className="paste-lab">
        <div className="paste-toolbar">
          <label className="paste-field">
            <span>语言栈</span>
            <select
              className="category-select"
              aria-label="选择代码语言"
              value={choice}
              disabled={recheck || busy !== null}
              onChange={(event) => {
                setChoice(event.target.value as SnippetLanguage | 'auto');
                setNotice('');
              }}
            >
              <option value="auto">自动识别</option>
              {SNIPPET_LANGUAGES.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label className="paste-field grow">
            <span>虚拟文件路径</span>
            <input
              type="text"
              value={customPath}
              readOnly={recheck || busy !== null}
              placeholder={defaultSnippetPath(language)}
              aria-label="虚拟文件路径"
              onChange={(event) => { setCustomPath(event.target.value); setNotice(''); }}
            />
          </label>
        </div>

        {!recheck && <div className="paste-presets" role="group" aria-label="载入真实示例片段">
          <span className="view-kicker">填入真实示例</span>
          {SNIPPET_PRESETS.map((preset) => (
            <button
              key={preset.id}
              className="tool-btn"
              type="button"
              disabled={busy !== null}
              onClick={() => void applyPreset(preset)}
            >
              {preset.label}
            </button>
          ))}
        </div>}

        <textarea
          className="paste-editor mono"
          ref={editor}
          readOnly={busy !== null}
          value={code}
          rows={13}
          spellCheck={false}
          aria-label="粘贴要分析的源码"
          placeholder="在此粘贴要分析的代码"
          onChange={(event) => handleCodeChange(event.target.value)}
          onKeyDown={(event) => {
            if (!event.nativeEvent.isComposing && (event.ctrlKey || event.metaKey) && event.key === 'Enter') {
              event.preventDefault();
              void submit();
            }
          }}
        />

        {notice && <p className="vl-error" role="alert">{notice}</p>}

        <div className="paste-foot">
          <span className="paste-meta mono">
            {displayPath} · {lineCount} 行 · 本地分析
          </span>
          <div className="paste-actions">
            {code && (
              <button
                className="btn quiet"
                type="button"
                disabled={busy !== null}
                onClick={() => {
                  setCode('');
                  if (!recheck) setCustomPath('');
                  setChoice('auto');
                  setNotice('');
                  editor.current?.focus();
                }}
              >
                清空
              </button>
            )}
            <button className="btn primary" type="button" disabled={busy !== null || !code.trim()} onClick={() => void submit()}>
              {busy === 'sample' ? '正在载入示例…' : busy === 'submit' ? '正在分析…' : recheck ? '复检片段' : '分析片段'}
              <span className="btn-arrow" aria-hidden="true">
                →
              </span>
            </button>
          </div>
        </div>
      </div>
    </OverlayShell>
  );
}
