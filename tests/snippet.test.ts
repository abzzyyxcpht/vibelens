import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyzeSync } from '../src/core/analyze';
import { normalizeFileSet } from '../src/core/ingest/fileFilter';
import { buildSnippetRawFile, detectSnippetLanguage, normalizeSnippetPath, snippetProjectId, validateSnippet } from '../src/core/ingest/snippet';
import * as workerClient from '../src/core/parsers/workerClient';
import { parseProjectSync } from '../src/core/parsers/parseProject';
import { useAppStore } from '../src/state/store';

describe('粘贴代码片段快检（snippet）', () => {
  afterEach(() => {
    useAppStore.getState().reset();
    vi.restoreAllMocks();
  });

  it('normalizes virtual paths, validates the parser choice and applies the actual byte limit', () => {
    expect(detectSnippetLanguage('import math\nprint(math.pi)')).toBe('py');
    const file = buildSnippetRawFile('export const pi = 3.14;', 'js', './lib/math');
    expect(file.path).toBe('lib/math.js');
    expect(validateSnippet(file, 'js')).toBeUndefined();
    expect(validateSnippet(file, 'go')).toMatch(/不一致/);
    expect(validateSnippet({ ...file, path: 'app.exe' })).toMatch(/扩展名/);
    expect(validateSnippet({ ...file, path: 'dist/app.js' })).toMatch(/无法分析/);
    expect(validateSnippet({ ...file, content: '界'.repeat(110_000) })).toMatch(/320 KB/);
    expect(() => normalizeSnippetPath('../app', 'js')).toThrow();
    expect(snippetProjectId({ ...file })).toBe(snippetProjectId(file));
    expect(snippetProjectId({ ...file, content: 'export const pi = 3;' })).not.toBe(snippetProjectId(file));
  });

  it('does not publish a health result when the initial Worker fails', async () => {
    vi.spyOn(workerClient, 'parseFilesInWorker').mockRejectedValue(new Error('Worker 未启动'));
    await expect(useAppStore.getState().ingestSnippet('demo.ts', 'export const n = 2;')).rejects.toThrow('Worker 未启动');
    expect(useAppStore.getState()).toMatchObject({ phase: 'error', auditStats: null, healthSnapshot: null, files: [] });
  });

  it('keeps a syntax error from becoming a successful zero-finding snippet', async () => {
    vi.spyOn(workerClient, 'parseFilesInWorker').mockImplementation(async files => parseProjectSync(files));
    const store = useAppStore.getState();
    await expect(store.ingestSnippet('broken.js', 'export function incomplete( {')).rejects.toThrow(/broken\.js:.*Unexpected token/);
    expect(useAppStore.getState()).toMatchObject({ phase: 'error', files: [], auditStats: null, healthSnapshot: null });
    await store.ingestSnippet('good.js', 'export const n = 1;');
    const original = useAppStore.getState();
    await expect(store.ingestSnippet('bad.js', 'const n = 1; const n = 2;')).rejects.toThrow(/bad\.js:/);
    expect(useAppStore.getState().source).toBe(original.source);
    expect(useAppStore.getState().files).toBe(original.files);
  });

  it('preserves the analyzed project when the next input or Worker fails', async () => {
    const parse = vi.spyOn(workerClient, 'parseFilesInWorker').mockImplementation(async files => parseProjectSync(files));
    await useAppStore.getState().ingestSnippet('demo.ts', 'export const n = 2;');
    await vi.waitFor(() => expect(useAppStore.getState().healthSnapshot).not.toBeNull());
    const original = useAppStore.getState();
    await expect(original.ingestSnippet('other.exe', 'sample')).rejects.toThrow();
    expect(useAppStore.getState().source).toBe(original.source);
    parse.mockRejectedValueOnce(new Error('Worker 未启动'));
    await expect(original.ingestSnippet('demo.ts', 'export const n = 3;')).rejects.toThrow('Worker 未启动');
    const state = useAppStore.getState();
    expect(state.phase).toBe('ready');
    expect(state.files).toBe(original.files);
    expect(state.source).toBe(original.source);
    expect(state.healthSnapshot).toBe(original.healthSnapshot);
    expect(state.auditStats).toBe(original.auditStats);
  });
  it('按语法特征准确识别 Go / Python / Vue / HTML / SQL / TSX / JS', () => {
    expect(detectSnippetLanguage('package main\nfunc main() {}')).toBe('go');
    expect(detectSnippetLanguage('import torch\ndef load(): return torch.load("a.pt")')).toBe('py');
    expect(detectSnippetLanguage('<template><div /></template><script setup></script>')).toBe('vue');
    expect(detectSnippetLanguage('<!doctype html><html><body></body></html>')).toBe('html');
    expect(detectSnippetLanguage('CREATE POLICY open_all ON users USING (true);')).toBe('sql');
    expect(detectSnippetLanguage('interface User { id: string }\nexport const View = () => <Card />;')).toBe('tsx');
    expect(detectSnippetLanguage('export function add(a, b) { return a + b; }')).toBe('js');
  });

  it('路径规范化自动补齐扩展名并可直通端侧分析管线', () => {
    expect(normalizeSnippetPath('', 'py')).toBe('app/snippet.py');
    expect(normalizeSnippetPath('api/check', 'go')).toBe('api/check.go');
    expect(normalizeSnippetPath('/src/demo.tsx', 'tsx')).toBe('src/demo.tsx');

    const raw = buildSnippetRawFile(
      'import yaml, torch\na = yaml.load(raw)\nb = torch.load("model.pt")\n',
      'py',
      'ml/check',
    );
    const normalized = normalizeFileSet([raw], { stripRoot: false });
    const result = analyzeSync(normalized.files);
    expect(result.parseErrors).toEqual([]);
    expect(result.audit.findings.filter((item) => item.ruleId === 'PY-003').length).toBe(2);
  });
});
