import type { CssDeclaration, ParsedFile, SourceFile } from '../../types';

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

function stripComments(content: string): string {
  return content.replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ' '));
}

export function parseCss(file: SourceFile): ParsedFile {
  const source = stripComments(file.content);
  const starts = buildLineStarts(source);
  const declarations: CssDeclaration[] = [];
  const imports: ParsedFile['imports'] = [];

  const importPattern = /@import\s+(?:url\(\s*)?['"]?([^'";)\s]+)['"]?\s*\)?/gi;
  for (const match of source.matchAll(importPattern)) {
    if (match[1] && typeof match.index === 'number') {
      imports.push({
        specifier: match[1],
        line: lineAt(starts, match.index),
        kind: 'static',
        symbols: [],
      });
    }
  }

  const blockPattern = /([^{}]+)\{([^{}]*)\}/g;
  for (const match of source.matchAll(blockPattern)) {
    const selector = (match[1] ?? '').replace(/\s+/g, ' ').trim();
    const body = match[2] ?? '';
    if (!selector || !body || typeof match.index !== 'number') continue;
    const bodyStart = match.index + match[0].indexOf('{') + 1;
    let cursor = 0;
    while (cursor < body.length) {
      let next = body.indexOf(';', cursor);
      if (next < 0) next = body.length;
      const segment = body.slice(cursor, next);
      const colon = segment.indexOf(':');
      if (colon > 0) {
        const property = segment.slice(0, colon).trim();
        const value = segment.slice(colon + 1).trim().slice(0, 300);
        if (property && value && !property.startsWith('@')) {
          declarations.push({
            property,
            value,
            selector,
            line: lineAt(starts, bodyStart + cursor),
          });
        }
      }
      cursor = next + 1;
    }
  }

  declarations.sort((a, b) => a.line - b.line);

  return {
    path: file.path,
    language: 'css',
    loc: source.split('\n').length,
    imports,
    exports: [],
    calls: [],
    domSinks: [],
    jsxTexts: [],
    jsxElements: [],
    functions: [],
    comments: [],
    css: declarations,
    hasJsx: false,
  };
}
