import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { analyzeSync } from '../src/core/analyze';
import { normalizeFileSet } from '../src/core/ingest/fileFilter';
import type { SourceFile } from '../src/core/types';

export function loadSampleFiles(sampleId: string): SourceFile[] {
  const root = join(process.cwd(), 'src', 'samples', sampleId);
  const paths: string[] = [];
  const walk = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const full = join(directory, entry.name);
      if (entry.isDirectory()) walk(full);
      else paths.push(full);
    }
  };
  walk(root);
  const raw = paths.map((full) => ({
    path: relative(root, full).replace(/\\/g, '/'),
    content: readFileSync(full, 'utf8'),
  }));
  return normalizeFileSet(raw, { stripRoot: false }).files;
}

export function analyzeSample(sampleId: string) {
  return analyzeSync(loadSampleFiles(sampleId));
}

export function makeFiles(entries: { path: string; content: string }[]): SourceFile[] {
  return normalizeFileSet(entries, { stripRoot: false }).files;
}
