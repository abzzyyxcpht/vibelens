import { normalizeFileSet, type RawFile } from './fileFilter';
import { normalizePath } from '../utils/path';
import { fnv1a } from '../utils/hash';

export type SnippetLanguage = 'tsx' | 'js' | 'py' | 'go' | 'vue' | 'html' | 'sql';

export interface SnippetLanguageMeta {
  id: SnippetLanguage;
  label: string;
  defaultFile: string;
}

export const SNIPPET_LANGUAGES: SnippetLanguageMeta[] = [
  { id: 'tsx', label: 'TypeScript / React', defaultFile: 'src/Snippet.tsx' },
  { id: 'js', label: 'JavaScript', defaultFile: 'src/snippet.js' },
  { id: 'py', label: 'Python (FastAPI / AI)', defaultFile: 'app/snippet.py' },
  { id: 'go', label: 'Go', defaultFile: 'cmd/snippet/main.go' },
  { id: 'vue', label: 'Vue SFC', defaultFile: 'src/Snippet.vue' },
  { id: 'html', label: 'HTML', defaultFile: 'index.html' },
  { id: 'sql', label: 'SQL / RLS', defaultFile: 'supabase/policies.sql' },
];

export interface SnippetSamplePreset {
  id: string;
  label: string;
  sampleId: string;
  filePath: string;
  language: SnippetLanguage;
}

/** 直接复用内置样本的真实源码文件，不在核心逻辑中内联演示字符串。 */
export const SNIPPET_PRESETS: SnippetSamplePreset[] = [
  {
    id: 'py-ai',
    label: 'Python AI 推理片段',
    sampleId: 'ai-research-backend',
    filePath: 'app/services/inference.py',
    language: 'py',
  },
  {
    id: 'go-proxy',
    label: 'Go 网关代理片段',
    sampleId: 'ai-research-backend',
    filePath: 'internal/proxy/fetch.go',
    language: 'go',
  },
  {
    id: 'react-comments',
    label: 'React 评论区片段',
    sampleId: 'xss-coupling-lab',
    filePath: 'src/features/comments/CommentBoard.jsx',
    language: 'js',
  },
];

/** 基于语法特征的确定性语言识别，用于粘贴代码时自动推荐扩展名。 */
export function detectSnippetLanguage(code: string): SnippetLanguage {
  const sample = code.slice(0, 8192).trim();
  if (!sample) return 'tsx';
  if (/^\s*package\s+[a-z_]\w*/m.test(sample) || /\bfunc\s+(?:\([^)]*\)\s*)?[A-Za-z_]\w*\s*\(/.test(sample)) {
    return 'go';
  }
  if (/<template[\s>]/i.test(sample) && /<script[\s>]/i.test(sample)) {
    return 'vue';
  }
  if (/^\s*<!doctype\s+html|^\s*<html[\s>]/i.test(sample)) {
    return 'html';
  }
  if (
    /^\s*(?:CREATE\s+POLICY|ALTER\s+TABLE|CREATE\s+TABLE|SELECT\s+.+\s+FROM)\b/im.test(sample) &&
    !/\b(?:function|const|let|import|def|func)\b/.test(sample)
  ) {
    return 'sql';
  }
  if (
    /^\s*(?:(?:async\s+)?def\s+[A-Za-z_]\w*\s*\(|from\s+[\w.]+\s+import\s+|import\s+[\w.]+(?:\s+as\s+\w+)?(?:\s*,\s*[\w.]+)*(?:\s*#.*)?\s*$)/m.test(
      sample,
    )
  ) {
    return 'py';
  }
  if (
    /\b(?:interface|type)\s+[A-Z]\w*|\:\s*(?:string|number|boolean|Record<|Promise<)|<[A-Z][A-Za-z0-9]*[\s/>]/.test(
      sample,
    )
  ) {
    return 'tsx';
  }
  return 'js';
}

export function defaultSnippetPath(language: SnippetLanguage): string {
  return SNIPPET_LANGUAGES.find((item) => item.id === language)?.defaultFile ?? 'src/Snippet.tsx';
}

export function normalizeSnippetPath(input: string, language: SnippetLanguage): string {
  const path = input.trim().replace(/\\/g, '/');
  if (/^[a-z]:|^\/\/|[\u0000-\u001f\u007f<>:"|?*]/i.test(path) || path.split('/').includes('..') || /\/(?:\.)?$/.test(path)) {
    throw new Error('请输入包含文件名的项目内路径，例如 src/app.ts。');
  }
  const cleaned = normalizePath(path);
  if (!cleaned) return defaultSnippetPath(language);
  const ext = `.${language}`;
  if (/\.[a-z0-9]+$/i.test(cleaned)) return cleaned;
  return `${cleaned}${ext}`;
}

export function buildSnippetRawFile(code: string, language: SnippetLanguage, filename?: string): RawFile {
  return {
    path: normalizeSnippetPath(filename ?? '', language),
    content: code,
  };
}

const extensionLanguages: Record<string, SnippetLanguage> = {
  ts: 'tsx', tsx: 'tsx', js: 'js', jsx: 'js', mjs: 'js', cjs: 'js', py: 'py', go: 'go',
  vue: 'vue', html: 'html', htm: 'html', sql: 'sql',
};

export function languageForSnippetPath(path: string): SnippetLanguage | undefined {
  const ext = /\.([a-z\d]+)$/i.exec(path.trim())?.[1].toLowerCase();
  return ext ? extensionLanguages[ext] : undefined;
}

export function validateSnippet(raw: RawFile, selected?: SnippetLanguage): string | undefined {
  if (!raw.content.trim()) return '请先粘贴代码。';
  const language = languageForSnippetPath(raw.path);
  if (!language) return '此扩展名不受片段快检支持。请更改文件名，或留空使用默认路径。';
  if (selected && selected !== language) return '文件扩展名与所选语言不一致。请调整路径或切换到自动识别。';
  const result = normalizeFileSet([raw]);
  if (!result.files.length) return `无法分析此片段：${result.skipped[0]?.reason ?? '文件路径无效'}。`;
}

export function snippetProjectId(raw: RawFile): string {
  return `snippet:${fnv1a(raw.path)}:${fnv1a(raw.content)}`;
}
