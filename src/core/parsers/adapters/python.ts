import type {
  ExportRef,
  ImportRef,
  ImportedSymbol,
  NetworkEndpoint,
  NetworkRoute,
  ParsedFile,
  SourceFile,
} from '../../types';

const CALL_KEYWORDS = new Set([
  'if',
  'for',
  'while',
  'return',
  'def',
  'class',
  'with',
  'except',
  'elif',
  'assert',
  'print',
  'lambda',
  'yield',
]);

const CALL_PATTERN = /([A-Za-z_][\w]*(?:\.[A-Za-z_][\w]*)*)\s*\(/g;
const ROUTE_PATTERN = /^\s*@([A-Za-z_][\w.]*)\.(get|post|put|patch|delete|route|api_route)\(\s*([^)]*)/i;
const URL_PATTERN = /https?:\/\/[^\s'"`)\]}]+/;
const ENDPOINT_CALL = /\b(requests|httpx|aiohttp|urllib|session)\./i;

function importSymbol(part: string): ImportedSymbol {
  const match = /^([\w.]+)(?:\s+as\s+([\w]+))?$/.exec(part.trim());
  const name = match?.[1] ?? part.trim();
  return { name, alias: match?.[2] ?? name.split('.').pop() ?? name, kind: 'named' };
}

function relativeSpecifier(dots: number, module: string): string {
  const prefix = dots <= 1 ? './' : '../'.repeat(dots - 1);
  return `${prefix}${module.replace(/\./g, '/')}`;
}

function endpointMethod(text: string): string {
  const named = /\.(get|post|put|patch|delete)\s*\(/i.exec(text);
  if (named) return named[1].toUpperCase();
  const keyword = /\bmethod\s*=\s*['"]([A-Za-z]+)['"]/.exec(text);
  if (keyword) return keyword[1].toUpperCase();
  const positional = /\brequest\s*\(\s*['"]([A-Za-z]+)['"]/.exec(text);
  if (positional) return positional[1].toUpperCase();
  return 'GET';
}

function routeMethods(line: string, fallback: string): string[] {
  const list = /methods\s*=\s*\[([^\]]*)\]/i.exec(line);
  if (list) {
    const methods = [...list[1].matchAll(/['"]([A-Za-z]+)['"]/g)].map((item) => item[1].toUpperCase());
    if (methods.length > 0) return methods;
  }
  if (fallback.toLowerCase() === 'route' || fallback.toLowerCase() === 'api_route') return ['GET'];
  return [fallback.toUpperCase()];
}

/** 轻量 Python 静态解析：导入依赖、路由、外部端点与调用事实，不做完整语法树。 */
export function parsePython(file: SourceFile): ParsedFile {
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

  lines.forEach((text, index) => {
    const line = index + 1;
    const trimmed = text.trim();

    const fromImport = /^from\s+(\.*)([\w.]*)\s+import\s+(.+)$/.exec(trimmed);
    if (fromImport) {
      const dots = fromImport[1].length;
      const module = fromImport[2];
      const specifier = dots > 0 ? relativeSpecifier(dots, module) : module;
      if (specifier) {
        const symbols = fromImport[3]
          .replace(/[()]/g, '')
          .split(',')
          .map((part) => part.trim())
          .filter(Boolean)
          .map(importSymbol);
        imports.push({ specifier, line, kind: 'static', symbols });
      }
    } else {
      const plainImport = /^import\s+(.+)$/.exec(trimmed);
      if (plainImport) {
        for (const part of plainImport[1].split(',')) {
          const symbol = importSymbol(part);
          if (!symbol.name) continue;
          imports.push({
            specifier: symbol.name.replace(/\./g, '/'),
            line,
            kind: 'static',
            symbols: [symbol],
          });
        }
      }
    }

    if (/^def\s+[A-Za-z_]\w*/.test(trimmed) || /^class\s+[A-Za-z_]\w*/.test(trimmed)) {
      const name = trimmed.split(/\s+/)[1]?.replace(/\(.*$/, '') ?? '';
      if (name) exports.push({ name, kind: 'named', line });
    }

    const route = ROUTE_PATTERN.exec(text);
    if (route) {
      const quoted = /['"]([^'"]+)['"]/.exec(route[3]);
      if (quoted) {
        for (const method of routeMethods(text, route[2])) {
          const key = `${method}:${quoted[1]}`;
          if (seenRoutes.has(key)) continue;
          seenRoutes.add(key);
          routes.push({ method, path: quoted[1], line });
        }
      }
    }

    if (URL_PATTERN.test(text) && ENDPOINT_CALL.test(text)) {
      const url = URL_PATTERN.exec(text)?.[0]?.replace(/[.,;]+$/, '');
      if (url) {
        const method = endpointMethod(text);
        const key = `${method}:${url}`;
        if (!seenEndpoints.has(key) && endpoints.length < 8) {
          seenEndpoints.add(key);
          endpoints.push({ method, url, line });
        }
      }
    }

    for (const match of text.matchAll(CALL_PATTERN)) {
      const callee = match[1];
      if (!callee.includes('.') && CALL_KEYWORDS.has(callee)) continue;
      const key = `${line}:${callee}`;
      if (seenCalls.has(key) || calls.length >= 2000) continue;
      seenCalls.add(key);
      calls.push({ callee, line });
    }

    if (/^#/.test(trimmed) && /TODO|FIXME|HACK|XXX/i.test(trimmed)) {
      comments.push({ text: trimmed.slice(1).trim().slice(0, 180), line });
    }
  });

  imports.sort((a, b) => a.line - b.line || a.specifier.localeCompare(b.specifier));
  exports.sort((a, b) => a.line - b.line);
  calls.sort((a, b) => a.line - b.line || a.callee.localeCompare(b.callee));
  endpoints.sort((a, b) => a.line - b.line || a.url.localeCompare(b.url));
  routes.sort((a, b) => a.line - b.line || a.method.localeCompare(b.method) || a.path.localeCompare(b.path));
  comments.sort((a, b) => a.line - b.line);

  return {
    path: file.path,
    language: file.language,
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
