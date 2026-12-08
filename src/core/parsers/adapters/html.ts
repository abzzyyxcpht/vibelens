import type { ParsedFile, SourceFile } from '../../types';

function buildLineStarts(content: string): number[] {
  const starts = [0];
  for (let i = 0; i < content.length; i += 1) {
    if (content[i] === '\n') starts.push(i + 1);
  }
  return starts;
}

function lineAt(starts: number[], index: number): number {
  let low = 0;
  let high = starts.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (starts[mid] <= index) low = mid + 1;
    else high = mid - 1;
  }
  return Math.max(1, high + 1);
}

function attributesOf(tag: string): Record<string, string> {
  const attributes: Record<string, string> = {};
  const pattern = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*["']([^"']*)["']/g;
  for (const match of tag.matchAll(pattern)) {
    attributes[match[1].toLowerCase()] = match[2];
  }
  return attributes;
}

export function parseHtml(file: SourceFile): ParsedFile {
  const content = file.content;
  const starts = buildLineStarts(content);
  const imports: ParsedFile['imports'] = [];
  const jsxTexts: { text: string; line: number }[] = [];

  for (const match of content.matchAll(/<script\b[^>]*>/gi)) {
    const tag = match[0];
    const attributes = attributesOf(tag);
    if (attributes.src && typeof match.index === 'number') {
      imports.push({
        specifier: attributes.src,
        line: lineAt(starts, match.index),
        kind: 'static',
        symbols: [],
      });
    }
  }

  for (const match of content.matchAll(/<link\b[^>]*>/gi)) {
    const attributes = attributesOf(match[0]);
    if (attributes.href && (attributes.rel ?? '').toLowerCase().includes('stylesheet') && typeof match.index === 'number') {
      imports.push({
        specifier: attributes.href,
        line: lineAt(starts, match.index),
        kind: 'static',
        symbols: [],
      });
    }
  }

  for (const match of content.matchAll(/>([^<]+)</g)) {
    const text = (match[1] ?? '').replace(/\s+/g, ' ').trim();
    if (!text || typeof match.index !== 'number') continue;
    if (jsxTexts.length >= 400) break;
    jsxTexts.push({ text: text.slice(0, 200), line: lineAt(starts, match.index) });
  }

  const comments: ParsedFile['comments'] = [];
  for (const match of content.matchAll(/<!--([\s\S]*?)-->/g)) {
    const text = (match[1] ?? '').trim();
    if (!/TODO|FIXME|HACK|XXX/i.test(text) || typeof match.index !== 'number') continue;
    comments.push({ text: text.slice(0, 180), line: lineAt(starts, match.index) });
  }

  return {
    path: file.path,
    language: 'html',
    loc: content.split('\n').length,
    imports,
    exports: [],
    calls: [],
    domSinks: [],
    jsxTexts,
    jsxElements: [],
    functions: [],
    comments,
    hasJsx: false,
  };
}
