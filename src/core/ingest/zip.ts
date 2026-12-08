import { strFromU8, unzipSync } from 'fflate';
import { MAX_FILE_BYTES, MAX_ZIP_BYTES, type RawFile } from './fileFilter';

export class ZipLimitError extends Error {}

/** ZIP 解包：只解码文本文件，单文件与总量上限在 normalizeFileSet 中再次校验。 */
export function readZipArchive(buffer: ArrayBuffer): RawFile[] {
  if (buffer.byteLength > MAX_ZIP_BYTES) {
    throw new ZipLimitError(`ZIP 超过 ${Math.round(MAX_ZIP_BYTES / 1024 / 1024)} MB 上限`);
  }
  const entries = unzipSync(new Uint8Array(buffer));
  const files: RawFile[] = [];
  for (const [rawPath, data] of Object.entries(entries)) {
    const path = rawPath.replace(/\\/g, '/');
    if (path.endsWith('/') || data.byteLength === 0) continue;
    if (data.byteLength > MAX_FILE_BYTES) continue;
    try {
      files.push({ path, content: strFromU8(data) });
    } catch {
      /* 非 UTF-8 文本直接跳过 */
    }
  }
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

export async function readZipFile(file: File): Promise<RawFile[]> {
  const buffer = await file.arrayBuffer();
  return readZipArchive(buffer);
}
