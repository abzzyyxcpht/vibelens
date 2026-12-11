import type { RawFile } from '../core/ingest/fileFilter';
import { getSample } from './manifest';

const MODULES = import.meta.glob('./**/*.{js,jsx,ts,tsx,py,go,mod,css,html,json,rules,sql,txt,toml}', {
  query: '?raw',
  import: 'default',
}) as Record<string, () => Promise<string>>;

/** 懒加载内置样本：未选中时不会进入主包。 */
export async function loadSampleRawFiles(sampleId: string): Promise<RawFile[]> {
  const descriptor = getSample(sampleId);
  if (!descriptor) throw new Error(`未知内置样本：${sampleId}`);
  const prefix = `./${sampleId}/`;
  const entries = Object.entries(MODULES)
    .filter(([path]) => path.startsWith(prefix))
    .sort(([left], [right]) => left.localeCompare(right));
  if (entries.length === 0) throw new Error(`样本 ${sampleId} 没有可读取的源码`);

  const loaded = await Promise.all(
    entries.map(async ([path, loader]) => ({
      path: path.slice(prefix.length),
      content: String(await loader()),
    })),
  );
  return loaded.sort((a, b) => a.path.localeCompare(b.path));
}
