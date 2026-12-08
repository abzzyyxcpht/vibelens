import { downloadBlob } from '../core/ingest/download';

/** 文件名只保留安全字符，避免中文项目名导致各平台下载异常。 */
export function safeFileName(label: string): string {
  const cleaned = label
    .replace(/[^\w\u4e00-\u9fa5.-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'vibelens';
}

export function downloadJson(filename: string, content: string): void {
  downloadBlob(filename, new Blob([content], { type: 'application/json;charset=utf-8' }));
}

export function downloadMarkdown(filename: string, content: string): void {
  downloadBlob(filename, new Blob([content], { type: 'text/markdown;charset=utf-8' }));
}

export function downloadSvgFile(filename: string, svg: string): void {
  downloadBlob(filename, new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
}

export function svgSize(svg: string): { width: number; height: number } {
  const width = /\bwidth="(\d+(?:\.\d+)?)"/.exec(svg)?.[1];
  const height = /\bheight="(\d+(?:\.\d+)?)"/.exec(svg)?.[1];
  return {
    width: width ? Number(width) : 880,
    height: height ? Number(height) : 560,
  };
}

export function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** 纯前端栅格化：SVG → Image → Canvas → PNG Blob，用于 2 倍高清导出。 */
export async function svgToPngBlob(svg: string, scale = 2): Promise<Blob> {
  const { width, height } = svgSize(svg);
  const image = new Image();
  image.decoding = 'async';
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error('SVG 栅格化失败'));
    image.src = svgDataUrl(svg);
  });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('无法创建画布上下文');
  context.fillStyle = '#faf9f5';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('PNG 编码失败'));
    }, 'image/png');
  });
}

export async function downloadPngFromSvg(filename: string, svg: string, scale = 2): Promise<void> {
  downloadBlob(filename, await svgToPngBlob(svg, scale));
}
