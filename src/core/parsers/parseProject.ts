import { parserRegistry } from '../registry';
import type { ParsedFile, ParsedProject, SourceFile } from '../types';
import { genericAdapter } from './adapters';
import { ensureParsersRegistered } from './registrySetup';

function fallbackParse(file: SourceFile): ParsedFile {
  return genericAdapter.parse(file);
}

/** 同步解析入口：Worker 与 Node 审计脚本共用。 */
export function parseProjectSync(
  files: SourceFile[],
  onProgress?: (done: number, total: number) => void,
): ParsedProject {
  ensureParsersRegistered();
  const adapters = parserRegistry.list();
  const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const parsedFiles: ParsedFile[] = [];
  const errors: string[] = [];

  files.forEach((file, index) => {
    const adapter = adapters.find((candidate) => candidate.supports(file)) ?? genericAdapter;
    try {
      const parsed = adapter.parse(file);
      if (adapter === genericAdapter) parsed.parseStatus = 'text-only';
      if (parsed.parseError) errors.push(`${file.path}: ${parsed.parseError}`);
      parsedFiles.push(parsed);
    } catch (error) {
      const message = error instanceof Error ? error.message : '未知解析错误';
      errors.push(`${file.path}: ${message}`);
      parsedFiles.push({ ...fallbackParse(file), parseStatus: 'failed', parseError: message });
    }
    if (onProgress && (index % 25 === 0 || index === files.length - 1)) {
      onProgress(index + 1, files.length);
    }
  });

  parsedFiles.sort((a, b) => a.path.localeCompare(b.path));
  const finished = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    files: parsedFiles,
    errors,
    parseMs: Math.max(0, Math.round(finished - started)),
  };
}
