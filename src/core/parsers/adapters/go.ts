import type {
  ExportRef,
  ImportRef,
  NetworkEndpoint,
  NetworkRoute,
  ParsedFile,
  SourceFile,
} from '../../types';

const CALL_KEYWORDS = new Set([
  'if',
  'for',
  'switch',
  'select',
  'func',
  'return',
  'go',
  'defer',
  'range',
  'make',
  'new',
  'len',
  'cap',
  'append',
  'copy',
  'delete',
  'close',
  'panic',
  'recover',
  'type',
  'struct',
  'interface',
  'map',
]);

const SINGLE_IMPORT = /^import\s+(?:([A-Za-z_.\w]*)\s+)?"([^"]+)"/;
const BLOCK_IMPORT_LINE = /^(?:([A-Za-z_.\w]*)\s+)?"([^"]+)"/;
const EXPORTED_FUNC = /^func\s+(?:\([^)]*\)\s*)?([A-Z]\w*)\s*\(/;
const EXPORTED_TYPE = /^type\s+([A-Z]\w*)\b/;
const CALL_PATTERN = /([A-Za-z_][\w]*(?:\.[A-Za-z_][\w]*)*)\s*\(/g;
const HANDLE_ROUTE = /\b(?:http|mux|router)\.(?:HandleFunc|Handle)\s*\(\s*"([^"]+)"/;
const FRAMEWORK_ROUTE = /\.(GET|POST|PUT|PATCH|DELETE|Any|Head|Options)\s*\(\s*"([^"]+)"/;
const HTTP_CLIENT_CALL = /\bhttp\.(Get|Post|PostForm|Head|NewRequest|NewRequestWithContext)\s*\(/;
const URL_PATTERN = /https?:\/\/[^\s"'`)\]}]+/;

/** 在不截断字符串字面量（如 "https://..."）的前提下剥离 Go 行尾注释。 */
function splitLineComment(line: string): { code: string; comment: string } {
  let quote: '"' | '`' | "'" | null = null;
  let escaped = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quote) {
      if (quote !== '`' && escaped) {
        escaped = false;
        continue;
      }
      if (quote !== '`' && ch === '\\') {
        escaped = true;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === '`' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '/' && line[i + 1] === '/') {
      return { code: line.slice(0, i), comment: line.slice(i + 2).trim() };
    }
  }
  return { code: line, comment: '' };
}

function makeImport(specifier: string, alias: string | undefined, line: number): ImportRef {
  const leaf = specifier.split('/').pop() ?? specifier;
  const kind = alias === '_' ? 'side-effect' : 'named';
  return {
    specifier,
    line,
    kind: 'static',
    symbols: [{ name: leaf, alias: alias && alias !== '_' ? alias : leaf, kind }],
  };
}

/** 轻量 Go 静态解析：单行 / 块级 import、导出符号、HTTP 路由与外部端点。 */
export function parseGo(file: SourceFile): ParsedFile {
  const lines = file.content.split(/\r?\n/);
  const imports: ImportRef[] = [];
  const exports: ExportRef[] = [];
  const calls: { callee: string; line: number }[] = [];
  const endpoints: NetworkEndpoint[] = [];
  const routes: NetworkRoute[] = [];
  const comments: { text: string; line: number }[] = [];
  const seenCalls = new Set<string>();
  const seenEndpoints = new Set<string>();
  const seenRoutes = new Set<string>();

  let inImportBlock = false;
  let inBlockComment = false;

  lines.forEach((rawLine, index) => {
    const line = index + 1;
    let text = rawLine;

    if (inBlockComment) {
      const end = text.indexOf('*/');
      if (end < 0) return;
      text = text.slice(end + 2);
      inBlockComment = false;
    }

    const blockStart = text.indexOf('/*');
    if (blockStart >= 0) {
      const blockEnd = text.indexOf('*/', blockStart + 2);
      if (blockEnd >= 0) {
        text = `${text.slice(0, blockStart)} ${text.slice(blockEnd + 2)}`;
      } else {
        text = text.slice(0, blockStart);
        inBlockComment = true;
      }
    }

    const { code, comment } = splitLineComment(text);
    if (comment) comments.push({ text: comment, line });
    text = code;

    const trimmed = text.trim();
    if (!trimmed) return;

    if (inImportBlock) {
      if (trimmed.startsWith(')')) {
        inImportBlock = false;
        return;
      }
      const match = BLOCK_IMPORT_LINE.exec(trimmed);
      if (match && match[2]) {
        imports.push(makeImport(match[2], match[1] || undefined, line));
      }
      return;
    }

    if (/^import\s*\($/.test(trimmed)) {
      inImportBlock = true;
      return;
    }

    const single = SINGLE_IMPORT.exec(trimmed);
    if (single && single[2]) {
      imports.push(makeImport(single[2], single[1] || undefined, line));
      return;
    }

    const fnMatch = EXPORTED_FUNC.exec(trimmed);
    if (fnMatch && fnMatch[1]) {
      exports.push({ name: fnMatch[1], kind: 'named', line });
    } else {
      const typeMatch = EXPORTED_TYPE.exec(trimmed);
      if (typeMatch && typeMatch[1]) {
        exports.push({ name: typeMatch[1], kind: 'named', line });
      }
    }

    const handleRoute = HANDLE_ROUTE.exec(text);
    if (handleRoute && handleRoute[1]) {
      const key = `ANY:${handleRoute[1]}`;
      if (!seenRoutes.has(key)) {
        seenRoutes.add(key);
        routes.push({ method: 'ANY', path: handleRoute[1], line });
      }
    }

    const fwRoute = FRAMEWORK_ROUTE.exec(text);
    if (fwRoute && fwRoute[1] && fwRoute[2]) {
      const method = fwRoute[1].toUpperCase();
      const key = `${method}:${fwRoute[2]}`;
      if (!seenRoutes.has(key)) {
        seenRoutes.add(key);
        routes.push({ method, path: fwRoute[2], line });
      }
    }

    const httpCall = HTTP_CLIENT_CALL.exec(text);
    const url = URL_PATTERN.exec(text)?.[0];
    if (httpCall && url) {
      const rawMethod = httpCall[1];
      const explicit = /NewRequest(?:WithContext)?\s*\([^"]*"([A-Z]+)"/.exec(text)?.[1];
      const method = explicit ?? (rawMethod.startsWith('Post') ? 'POST' : rawMethod === 'Head' ? 'HEAD' : 'GET');
      const key = `${method}:${url}`;
      if (!seenEndpoints.has(key)) {
        seenEndpoints.add(key);
        endpoints.push({ method, url, line });
      }
    }

    for (const match of text.matchAll(CALL_PATTERN)) {
      const callee = match[1];
      if (!callee || CALL_KEYWORDS.has(callee)) continue;
      const key = `${callee}@${line}`;
      if (!seenCalls.has(key)) {
        seenCalls.add(key);
        calls.push({ callee, line });
      }
    }
  });

  return {
    path: file.path,
    language: 'go',
    loc: lines.length,
    imports,
    exports,
    calls,
    domSinks: [],
    jsxTexts: [],
    jsxElements: [],
    functions: [],
    comments,
    endpoints,
    routes,
    hasJsx: false,
  };
}
