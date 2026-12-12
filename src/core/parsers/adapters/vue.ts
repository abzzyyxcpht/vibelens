import type {
  CssDeclaration,
  DomSink,
  FileLanguage,
  JsxElementInfo,
  ParsedFile,
  SourceFile,
} from '../../types';
import { parseCss } from './css';
import { parseJsTs } from './jsTs';

interface Block {
  content: string;
  start: number;
  end: number;
  attributes: string;
}

function lineAtIndex(content: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < content.length; i += 1) {
    if (content[i] === '\n') line += 1;
  }
  return line;
}

function maskOutside(content: string, ranges: Block[]): string {
  const keep = new Uint8Array(content.length);
  for (const range of ranges) {
    for (let index = range.start; index < range.end; index += 1) keep[index] = 1;
  }
  let result = '';
  for (let index = 0; index < content.length; index += 1) {
    const char = content[index];
    result += keep[index] === 1 || char === '\n' ? char : ' ';
  }
  return result;
}

function collectBlocks(content: string, tag: string): Block[] {
  const pattern = new RegExp(`<${tag}\\b([^>]*)>([\\s\\S]*?)<\\/${tag}>`, 'gi');
  const blocks: Block[] = [];
  for (const match of content.matchAll(pattern)) {
    const attributes = match[1] ?? '';
    const body = match[2] ?? '';
    const start = (match.index ?? 0) + match[0].indexOf('>') + 1;
    blocks.push({ content: body, start, end: start + body.length, attributes });
  }
  return blocks;
}

function dedupeSinks(sinks: DomSink[]): DomSink[] {
  const seen = new Set<string>();
  const result: DomSink[] = [];
  for (const sink of sinks.sort((a, b) => a.line - b.line || a.kind.localeCompare(b.kind))) {
    const key = `${sink.kind}:${sink.line}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(sink);
  }
  return result;
}

function dedupeDeclarations(items: CssDeclaration[]): CssDeclaration[] {
  const seen = new Set<string>();
  const result: CssDeclaration[] = [];
  for (const item of items.sort((a, b) => a.line - b.line || a.property.localeCompare(b.property))) {
    const key = `${item.line}:${item.property}:${item.value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(item);
  }
  return result;
}

function templateFacts(
  content: string,
  template: Block,
): { elements: JsxElementInfo[]; sinks: DomSink[]; texts: { text: string; line: number }[] } {
  const slice = template.content;
  const elements: JsxElementInfo[] = [];
  const sinks: DomSink[] = [];
  const texts: { text: string; line: number }[] = [];
  const tagPattern = /<([A-Za-z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;

  for (const match of slice.matchAll(tagPattern)) {
    const name = match[1];
    const attrText = match[2] ?? '';
    const baseLine = lineAtIndex(content, template.start + (match.index ?? 0));
    const attributes: JsxElementInfo['attributes'] = [];
    const attrPattern = /([:@#]?[\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    for (const attr of attrText.matchAll(attrPattern)) {
      const attrName = attr[1];
      const value = attr[2] ?? attr[3] ?? '';
      attributes.push({ name: attrName, value, line: baseLine });
      if (attrName === 'v-html' || attrName === ':innerhtml') {
        sinks.push({ kind: 'innerHTML', line: baseLine, snippet: match[0].trim().slice(0, 160) });
      }
      if (attrName === 'href' && /^\s*javascript:/i.test(value)) {
        sinks.push({ kind: 'javascript-url', line: baseLine, snippet: match[0].trim().slice(0, 160) });
      }
    }
    elements.push({ name, line: baseLine, attributes });
  }

  const textPattern = />([^<>]+)</g;
  for (const match of slice.matchAll(textPattern)) {
    const text = (match[1] ?? '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    texts.push({ text: text.slice(0, 200), line: lineAtIndex(content, template.start + (match.index ?? 0) + 1) });
    if (texts.length >= 500) break;
  }

  elements.sort((a, b) => a.line - b.line);
  return { elements, sinks, texts };
}

/** Vue 单文件组件：按 script / template / style 拆分，保留原始行号。 */
export function parseVue(file: SourceFile): ParsedFile {
  const scripts = collectBlocks(file.content, 'script');
  const styles = collectBlocks(file.content, 'style');
  const templates = collectBlocks(file.content, 'template');

  const scriptLang: FileLanguage = /lang\s*=\s*["']ts["']/i.test(scripts[0]?.attributes ?? '') ? 'ts' : 'js';
  const scriptMasked = maskOutside(file.content, scripts);
  const scriptParsed = parseJsTs({
    ...file,
    content: scriptMasked,
    language: scripts.length > 0 ? scriptLang : 'js',
  });

  const styleMasked = maskOutside(file.content, styles);
  const styleParsed = parseCss({ ...file, content: styleMasked });

  const elements: JsxElementInfo[] = [];
  const sinks: DomSink[] = [];
  const texts: { text: string; line: number }[] = [];
  for (const template of templates) {
    const facts = templateFacts(file.content, template);
    elements.push(...facts.elements);
    sinks.push(...facts.sinks);
    texts.push(...facts.texts);
  }

  return {
    path: file.path,
    language: 'vue',
    loc: file.content.split(/\r?\n/).length,
    imports: [...scriptParsed.imports, ...styleParsed.imports].sort(
      (a, b) => a.line - b.line || a.specifier.localeCompare(b.specifier),
    ),
    exports: scriptParsed.exports,
    calls: scriptParsed.calls,
    domSinks: dedupeSinks([...scriptParsed.domSinks, ...sinks]),
    jsxTexts: [...scriptParsed.jsxTexts, ...texts].sort((a, b) => a.line - b.line),
    jsxElements: [...scriptParsed.jsxElements, ...elements].sort((a, b) => a.line - b.line),
    functions: scriptParsed.functions,
    comments: scriptParsed.comments,
    css: dedupeDeclarations(styleParsed.css ?? []),
    endpoints: scriptParsed.endpoints,
    hasJsx: templates.length > 0 || scriptParsed.hasJsx,
    ...(scriptParsed.parseError ? {
      parseStatus: templates.length || styles.length ? 'recovered' as const : scriptParsed.parseStatus,
      parseError: `script：${scriptParsed.parseError}`,
    } : {}),
  };
}
