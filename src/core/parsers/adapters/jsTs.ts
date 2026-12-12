import { parse } from '@babel/parser';
import type {
  DomSink,
  ExportRef,
  FileLanguage,
  FunctionShape,
  ImportRef,
  ImportedSymbol,
  JsxElementInfo,
  NetworkEndpoint,
  ParsedFile,
  SourceFile,
} from '../../types';

type BabelPlugin = NonNullable<NonNullable<Parameters<typeof parse>[1]>['plugins']>[number];

interface AstNode {
  type: string;
  loc?: { start: { line: number; column: number } };
  [key: string]: unknown;
}

function isNode(value: unknown): value is AstNode {
  return typeof value === 'object' && value !== null && typeof (value as { type?: unknown }).type === 'string';
}

function lineOf(node: AstNode): number {
  return node.loc?.start.line ?? 1;
}

function nameOf(node: unknown): string | null {
  if (!isNode(node)) return null;
  if (typeof node.name === 'string') return node.name;
  if (typeof node.value === 'string') return node.value;
  return null;
}

function stringValue(node: unknown): string | null {
  if (!isNode(node)) return null;
  return typeof node.value === 'string' ? node.value : null;
}

function arrayOf(value: unknown): AstNode[] {
  return Array.isArray(value) ? value.filter(isNode) : [];
}

function calleeName(node: unknown): string {
  if (!isNode(node)) return '';
  if (node.type === 'Identifier') return String(node.name ?? '');
  if (node.type === 'Import') return 'import';
  if (node.type === 'MemberExpression' || node.type === 'OptionalMemberExpression') {
    const objectName = calleeName(node.object);
    const propertyName = nameOf(node.property) ?? '';
    return objectName ? `${objectName}.${propertyName}` : propertyName;
  }
  if (node.type === 'CallExpression') return calleeName(node.callee);
  return '';
}

function pickPlugins(language: FileLanguage): BabelPlugin[] {
  const plugins: BabelPlugin[] = [
    'decorators-legacy',
    'classProperties',
    'classPrivateProperties',
    'classPrivateMethods',
    'dynamicImport',
    'topLevelAwait',
    'exportDefaultFrom',
    'exportNamespaceFrom',
  ];
  if (language === 'ts' || language === 'tsx') {
    plugins.push(['typescript', { isTSX: language === 'tsx', allExtensions: true }] as unknown as BabelPlugin);
    if (language === 'tsx') plugins.push('jsx');
  } else {
    plugins.push('jsx');
  }
  return plugins;
}

function classifyFunctionBody(body: unknown): FunctionShape['shape'] | null {
  if (!isNode(body) || body.type !== 'BlockStatement') return null;
  const statements = arrayOf(body.body);
  if (statements.length === 0) return 'empty';
  if (statements.length !== 1) return null;
  const statement = statements[0];
  if (statement.type === 'ExpressionStatement') {
    const expression = statement.expression;
    if (isNode(expression) && expression.type === 'CallExpression') {
      if (calleeName(expression.callee).startsWith('console.')) return 'console-only';
    }
    return null;
  }
  if (statement.type === 'ReturnStatement') {
    const argument = statement.argument;
    if (!argument || (isNode(argument) && argument.type === 'NullLiteral')) return 'return-null';
    return null;
  }
  if (statement.type === 'ThrowStatement') {
    const argument = statement.argument;
    if (isNode(argument) && argument.type === 'NewExpression') {
      const args = arrayOf(argument.arguments);
      const message = stringValue(args[0]);
      if (message && /not implemented|unimplemented|\btodo\b/i.test(message)) return 'throw-not-implemented';
    }
  }
  return null;
}

function jsxElementName(node: unknown): string {
  if (!isNode(node)) return '';
  if (node.type === 'JSXIdentifier') return String(node.name ?? '');
  if (node.type === 'JSXMemberExpression') {
    const objectName = jsxElementName(node.object);
    const propertyName = jsxElementName(node.property);
    return objectName ? `${objectName}.${propertyName}` : propertyName;
  }
  if (node.type === 'JSXNamespacedName') {
    return `${jsxElementName(node.namespace)}:${jsxElementName(node.name)}`;
  }
  return '';
}

function absoluteUrl(value: string): string | null {
  return /^(?:https?|wss?):\/\/[^\s'"`]+$/i.test(value.trim()) ? value.trim() : null;
}

function resolvedUrl(node: unknown, constUrls: Map<string, string>): string | null {
  if (!isNode(node)) return null;
  if (node.type === 'StringLiteral') return absoluteUrl(String(node.value ?? ''));
  if (node.type === 'Identifier') return constUrls.get(String(node.name ?? '')) ?? null;
  if (node.type === 'TemplateLiteral') {
    const quasis = arrayOf(node.quasis);
    const expressions = arrayOf(node.expressions);
    let result = '';
    for (let index = 0; index < quasis.length; index += 1) {
      const value = quasis[index].value as { cooked?: string } | undefined;
      result += value?.cooked ?? '';
      if (index < expressions.length) {
        const expression = expressions[index];
        const part = isNode(expression) && expression.type === 'Identifier'
          ? constUrls.get(String(expression.name ?? '')) ?? ''
          : '';
        result += part;
      }
    }
    return absoluteUrl(result);
  }
  return null;
}

function httpMethod(callee: string, init: unknown): string {
  const named = /\.(get|post|put|patch|delete|head|options)$/i.exec(callee);
  if (named) return named[1].toUpperCase();
  if (isNode(init) && init.type === 'ObjectExpression') {
    for (const property of arrayOf(init.properties)) {
      if (nameOf(property.key) !== 'method') continue;
      const value = stringValue(property.value);
      if (value) return value.toUpperCase();
    }
  }
  return 'GET';
}

function collectJsxAttributes(node: AstNode): JsxElementInfo['attributes'] {
  const attributes: JsxElementInfo['attributes'] = [];
  for (const attr of arrayOf(node.attributes)) {
    if (attr.type !== 'JSXAttribute') continue;
    const name = jsxElementName(attr.name);
    if (!name) continue;
    const valueNode = attr.value;
    let value: string | null = null;
    if (isNode(valueNode)) {
      if (valueNode.type === 'StringLiteral') value = String(valueNode.value ?? '');
      else if (valueNode.type === 'JSXExpressionContainer') value = null;
      else value = stringValue(valueNode);
    }
    attributes.push({ name, value, line: lineOf(attr) });
  }
  return attributes;
}

export function parseJsTs(file: SourceFile): ParsedFile {
  const lines = file.content.split('\n');
  const imports: ImportRef[] = [];
  const exports: ExportRef[] = [];
  const calls: { callee: string; line: number }[] = [];
  const domSinks: DomSink[] = [];
  const jsxTexts: { text: string; line: number }[] = [];
  const jsxElements: JsxElementInfo[] = [];
  const functions: FunctionShape[] = [];
  const comments: { text: string; line: number }[] = [];
  const endpoints: NetworkEndpoint[] = [];
  let hasJsx = false;
  let parseError: string | undefined;

  const snippet = (line: number): string => (lines[line - 1] ?? '').trim().slice(0, 160);
  const seenEndpoints = new Set<string>();
  const pushEndpoint = (method: string, url: string, line: number): void => {
    const key = `${method}:${url}`;
    if (seenEndpoints.has(key) || endpoints.length >= 8) return;
    seenEndpoints.add(key);
    endpoints.push({ method, url, line });
  };

  let ast: ReturnType<typeof parse>;
  try {
    ast = parse(file.content, {
      sourceType: 'unambiguous',
      errorRecovery: true,
      allowReturnOutsideFunction: true,
      allowAwaitOutsideFunction: true,
      plugins: pickPlugins(file.language),
    });
  } catch (error) {
    return {
      path: file.path,
      language: file.language,
      loc: lines.length,
      imports: [],
      exports: [],
      calls: [],
      domSinks: [],
      jsxTexts: [],
      jsxElements: [],
      functions: [],
      comments: [],
      endpoints: [],
      hasJsx: false,
      parseStatus: 'failed',
      parseError: error instanceof Error ? error.message : '解析失败',
    };
  }

  const parseErrors = (ast as unknown as { errors?: { message?: string }[] }).errors;
  if (parseErrors && parseErrors.length > 0) {
    parseError = parseErrors[0]?.message ?? '解析告警';
  }

  const rawComments = (ast as unknown as { comments?: { value?: string; loc?: { start: { line: number } } }[] }).comments ?? [];
  for (const comment of rawComments) {
    const text = String(comment.value ?? '').trim();
    if (!text || !/TODO|FIXME|HACK|XXX/i.test(text)) continue;
    comments.push({ text: text.slice(0, 180), line: comment.loc?.start.line ?? 1 });
  }

  // 预扫描顶层 URL 常量，让 fetch(API_BASE) 与模板字符串也能还原为绝对端点。
  const constUrls = new Map<string, string>();
  const preStack: AstNode[] = [];
  if (isNode(ast.program)) preStack.push(ast.program);
  while (preStack.length > 0) {
    const node = preStack.pop() as AstNode;
    if (node.type === 'VariableDeclarator') {
      const name = nameOf(node.id);
      const init = node.init;
      if (name && isNode(init) && init.type === 'StringLiteral') {
        const value = absoluteUrl(String(init.value ?? ''));
        if (value) constUrls.set(name, value);
      }
    }
    for (const key of Object.keys(node)) {
      if (key === 'loc' || key === 'start' || key === 'end' || key === 'extra') continue;
      const value = node[key];
      if (Array.isArray(value)) {
        for (const item of value) if (isNode(item)) preStack.push(item);
      } else if (isNode(value)) {
        preStack.push(value);
      }
    }
  }

  const stack: AstNode[] = [];
  if (isNode(ast.program)) stack.push(ast.program);

  while (stack.length > 0) {
    const node = stack.pop() as AstNode;

    switch (node.type) {
      case 'ImportDeclaration': {
        const specifier = stringValue(node.source);
        if (specifier) {
          const symbols: ImportedSymbol[] = [];
          for (const spec of arrayOf(node.specifiers)) {
            const alias = nameOf(spec.local) ?? '';
            if (spec.type === 'ImportDefaultSpecifier') {
              symbols.push({ name: 'default', alias, kind: 'default' });
            } else if (spec.type === 'ImportNamespaceSpecifier') {
              symbols.push({ name: '*', alias, kind: 'namespace' });
            } else {
              symbols.push({ name: nameOf(spec.imported) ?? alias, alias, kind: 'named' });
            }
          }
          imports.push({ specifier, line: lineOf(node), kind: 'static', symbols });
        }
        break;
      }
      case 'ExportNamedDeclaration': {
        const source = stringValue(node.source);
        if (source) {
          const symbols: ImportedSymbol[] = arrayOf(node.specifiers).map((spec) => ({
            name: nameOf(spec.local) ?? nameOf(spec.exported) ?? '*',
            alias: nameOf(spec.exported) ?? '*',
            kind: 'named' as const,
          }));
          imports.push({ specifier: source, line: lineOf(node), kind: 'reexport', symbols });
        }
        const declaration = node.declaration;
        if (isNode(declaration)) {
          if (declaration.type === 'VariableDeclaration') {
            for (const declarator of arrayOf(declaration.declarations)) {
              const name = nameOf(declarator.id);
              if (name) exports.push({ name, kind: source ? 'reexport' : 'named', line: lineOf(declarator) });
            }
          } else {
            const name = nameOf(declaration.id);
            if (name) exports.push({ name, kind: source ? 'reexport' : 'named', line: lineOf(declaration) });
          }
        }
        for (const spec of arrayOf(node.specifiers)) {
          const exported = nameOf(spec.exported);
          if (exported) {
            exports.push({ name: exported, kind: source ? 'reexport' : 'named', line: lineOf(spec), source: source ?? undefined });
          }
        }
        break;
      }
      case 'ExportAllDeclaration': {
        const source = stringValue(node.source);
        if (source) {
          imports.push({
            specifier: source,
            line: lineOf(node),
            kind: 'reexport',
            symbols: [{ name: '*', alias: '*', kind: 'namespace' }],
          });
        }
        exports.push({ name: '*', kind: 'all', line: lineOf(node), source: source ?? undefined });
        break;
      }
      case 'ExportDefaultDeclaration': {
        exports.push({ name: 'default', kind: 'default', line: lineOf(node) });
        const declaration = node.declaration;
        if (isNode(declaration)) {
          const shape = classifyFunctionBody(declaration.body);
          if (shape) functions.push({ name: 'default', line: lineOf(declaration), shape });
        }
        break;
      }
      case 'VariableDeclarator': {
        const declaration = node.init;
        if (isNode(declaration) && ['ArrowFunctionExpression', 'FunctionExpression'].includes(declaration.type)) {
          const shape = classifyFunctionBody(declaration.body);
          const name = nameOf(node.id) ?? '(anonymous)';
          if (shape) functions.push({ name, line: lineOf(node), shape });
        }
        break;
      }
      case 'FunctionDeclaration':
      case 'ObjectMethod':
      case 'ClassMethod': {
        const shape = classifyFunctionBody(node.body);
        if (shape) {
          const name = nameOf(node.id) ?? nameOf(node.key) ?? '(anonymous)';
          functions.push({ name, line: lineOf(node), shape });
        }
        break;
      }
      case 'CallExpression':
      case 'OptionalCallExpression': {
        const callee = calleeName(node.callee);
        if (callee) calls.push({ callee, line: lineOf(node) });
        const args = arrayOf(node.arguments);
        if (callee === 'require' && args.length > 0) {
          const specifier = stringValue(args[0]);
          if (specifier) imports.push({ specifier, line: lineOf(node), kind: 'require', symbols: [] });
        }
        if (callee === 'import' && args.length > 0) {
          const specifier = stringValue(args[0]);
          if (specifier) imports.push({ specifier, line: lineOf(node), kind: 'dynamic', symbols: [] });
        }
        if (callee === 'eval') {
          domSinks.push({ kind: 'eval', line: lineOf(node), snippet: snippet(lineOf(node)) });
        }
        if (callee === 'document.write') {
          domSinks.push({ kind: 'document.write', line: lineOf(node), snippet: snippet(lineOf(node)) });
        }
        if (callee.endsWith('.insertAdjacentHTML')) {
          domSinks.push({ kind: 'insertAdjacentHTML', line: lineOf(node), snippet: snippet(lineOf(node)) });
        }
        if (callee.endsWith('.postMessage') && args.length >= 2 && stringValue(args[1]) === '*') {
          domSinks.push({ kind: 'postMessage-wildcard', line: lineOf(node), snippet: snippet(lineOf(node)) });
        }
        const firstUrl = resolvedUrl(args[0], constUrls);
        if (firstUrl && (callee === 'fetch' || callee.endsWith('.fetch'))) {
          pushEndpoint(httpMethod(callee, args[1]), firstUrl, lineOf(node));
        } else if (firstUrl && /^axios\.\w+$/i.test(callee)) {
          pushEndpoint(httpMethod(callee, null), firstUrl, lineOf(node));
        } else if (callee.endsWith('.open') && args.length >= 2) {
          const method = stringValue(args[0])?.toUpperCase() ?? 'GET';
          const resolved = resolvedUrl(args[1], constUrls);
          if (resolved) pushEndpoint(method, resolved, lineOf(node));
        }
        break;
      }
      case 'NewExpression': {
        const callee = calleeName(node.callee);
        if (callee === 'Function') {
          domSinks.push({ kind: 'new-function', line: lineOf(node), snippet: snippet(lineOf(node)) });
        }
        if (callee === 'WebSocket' || callee === 'EventSource') {
          const url = resolvedUrl(arrayOf(node.arguments)[0], constUrls);
          if (url) pushEndpoint(callee === 'WebSocket' ? 'WS' : 'GET', url, lineOf(node));
        }
        break;
      }
      case 'AssignmentExpression': {
        const left = node.left;
        if (isNode(left) && (left.type === 'MemberExpression' || left.type === 'OptionalMemberExpression')) {
          const property = nameOf(left.property);
          if (property === 'innerHTML' || property === 'outerHTML') {
            domSinks.push({ kind: property, line: lineOf(node), snippet: snippet(lineOf(node)) });
          }
        }
        break;
      }
      case 'JSXElement':
      case 'JSXFragment': {
        hasJsx = true;
        if (node.type === 'JSXElement' && jsxElements.length < 500) {
          const opening = node.openingElement;
          const elementName = isNode(opening) ? jsxElementName(opening.name) : '';
          const attributes = isNode(opening) ? collectJsxAttributes(opening) : [];
          jsxElements.push({ name: elementName, line: lineOf(node), attributes });
          for (const attr of attributes) {
            if (attr.name === 'dangerouslySetInnerHTML') {
              domSinks.push({ kind: 'dangerouslySetInnerHTML', line: attr.line, snippet: snippet(attr.line) });
            }
            if (attr.name === 'href' && attr.value && /^\s*javascript:/i.test(attr.value)) {
              domSinks.push({ kind: 'javascript-url', line: attr.line, snippet: snippet(attr.line) });
            }
          }
        }
        break;
      }
      case 'JSXText': {
        const text = String(node.value ?? '').replace(/\s+/g, ' ').trim();
        if (text && jsxTexts.length < 500) {
          jsxTexts.push({ text: text.slice(0, 200), line: lineOf(node) });
        }
        break;
      }
      default:
        break;
    }

    for (const key of Object.keys(node)) {
      if (
        key === 'loc' ||
        key === 'start' ||
        key === 'end' ||
        key === 'extra' ||
        key === 'comments' ||
        key === 'leadingComments' ||
        key === 'trailingComments' ||
        key === 'innerComments'
      ) {
        continue;
      }
      const value = node[key];
      if (Array.isArray(value)) {
        for (const item of value) {
          if (isNode(item)) stack.push(item);
        }
      } else if (isNode(value)) {
        stack.push(value);
      }
    }
  }

  imports.sort((a, b) => a.line - b.line);
  exports.sort((a, b) => a.line - b.line);
  calls.sort((a, b) => a.line - b.line);
  domSinks.sort((a, b) => a.line - b.line);
  jsxTexts.sort((a, b) => a.line - b.line);
  jsxElements.sort((a, b) => a.line - b.line);
  functions.sort((a, b) => a.line - b.line);
  comments.sort((a, b) => a.line - b.line);

  const dedupedSinks: DomSink[] = [];
  const seenSinks = new Set<string>();
  for (const sink of domSinks) {
    const key = `${sink.kind}:${sink.line}`;
    if (seenSinks.has(key)) continue;
    seenSinks.add(key);
    dedupedSinks.push(sink);
  }

  const dedupedFunctions: FunctionShape[] = [];
  const seenFunctions = new Set<string>();
  for (const fn of functions) {
    const key = `${fn.name}:${fn.line}:${fn.shape}`;
    if (seenFunctions.has(key)) continue;
    seenFunctions.add(key);
    dedupedFunctions.push(fn);
  }

  return {
    path: file.path,
    language: file.language,
    loc: lines.length,
    imports,
    exports,
    calls,
    domSinks: dedupedSinks,
    jsxTexts,
    jsxElements,
    functions: dedupedFunctions,
    comments,
    endpoints,
    hasJsx,
    ...(parseError ? { parseStatus: 'recovered' as const } : {}),
    parseError,
  };
}
