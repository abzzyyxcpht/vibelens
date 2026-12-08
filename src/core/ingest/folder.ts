import { MAX_FILES, type RawFile } from './fileFilter';

interface DirectoryReader {
  readEntries(callback: (entries: FsEntryLike[]) => void, error?: (error: unknown) => void): void;
}

interface FsEntryLike {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (callback: (file: File) => void, error?: (error: unknown) => void) => void;
  createReader?: () => DirectoryReader;
}

function readEntry(entry: FsEntryLike): Promise<File> {
  return new Promise((resolve, reject) => {
    if (!entry.file) {
      reject(new Error(`无法读取文件：${entry.name}`));
      return;
    }
    entry.file(resolve, reject);
  });
}

function readBatch(reader: DirectoryReader): Promise<FsEntryLike[]> {
  return new Promise((resolve, reject) => {
    reader.readEntries(resolve, reject);
  });
}

async function walkEntry(entry: FsEntryLike, prefix: string, output: RawFile[]): Promise<void> {
  if (output.length > MAX_FILES * 3) return;
  if (entry.isFile) {
    const file = await readEntry(entry);
    output.push({ path: `${prefix}${file.name}`, content: await file.text() });
    return;
  }
  if (entry.isDirectory && entry.createReader) {
    const reader = entry.createReader();
    const nextPrefix = `${prefix}${entry.name}/`;
    for (;;) {
      const batch = await readBatch(reader);
      if (batch.length === 0) break;
      for (const child of batch) {
        await walkEntry(child, nextPrefix, output);
      }
    }
  }
}

export async function readFileList(fileList: FileList | File[]): Promise<RawFile[]> {
  const files = Array.from(fileList);
  const output: RawFile[] = [];
  for (const file of files) {
    if (output.length > MAX_FILES * 3) break;
    const relative = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
    output.push({ path: relative && relative.length > 0 ? relative : file.name, content: await file.text() });
  }
  return output;
}

export interface DroppedPayload {
  kind: 'folder' | 'files' | 'zip';
  label: string;
  file: File | null;
  files: RawFile[];
}

export async function readDataTransfer(dataTransfer: DataTransfer): Promise<DroppedPayload | null> {
  const items = Array.from(dataTransfer.items ?? []);
  const entries = items
    .map((item) => {
      const withEntry = item as DataTransferItem & { webkitGetAsEntry?: () => unknown };
      const rawEntry = withEntry.webkitGetAsEntry?.() ?? null;
      return rawEntry ? (rawEntry as FsEntryLike) : null;
    })
    .filter((entry): entry is FsEntryLike => entry !== null);

  if (entries.length > 0) {
    if (entries.length === 1 && entries[0].isFile && entries[0].name.toLowerCase().endsWith('.zip')) {
      const zipFile = await readEntry(entries[0]);
      return { kind: 'zip', label: zipFile.name, file: zipFile, files: [] };
    }
    const output: RawFile[] = [];
    for (const entry of entries) {
      await walkEntry(entry, '', output);
    }
    return {
      kind: entries.length === 1 && entries[0].isDirectory ? 'folder' : 'files',
      label: entries.length === 1 ? entries[0].name : `${entries.length} 个拖拽项`,
      file: null,
      files: output,
    };
  }

  const files = Array.from(dataTransfer.files ?? []);
  if (files.length === 1 && files[0].name.toLowerCase().endsWith('.zip')) {
    return { kind: 'zip', label: files[0].name, file: files[0], files: [] };
  }
  if (files.length > 0) {
    return { kind: 'files', label: files[0].name, file: null, files: await readFileList(files) };
  }
  return null;
}
