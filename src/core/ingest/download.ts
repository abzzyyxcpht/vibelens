import { strToU8, zipSync } from 'fflate';
import type { CompiledArtifact } from '../types';

export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadText(filename: string, content: string): void {
  downloadBlob(filename, new Blob([content], { type: 'text/markdown;charset=utf-8' }));
}

export function buildContractZip(artifacts: CompiledArtifact[]): Blob {
  const entries: Record<string, Uint8Array> = {};
  for (const artifact of artifacts) {
    entries[artifact.path] = strToU8(artifact.content);
  }
  return new Blob([zipSync(entries)], { type: 'application/zip' });
}
