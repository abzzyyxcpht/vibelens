import type { LanguageParserAdapter, ParsedFile, SourceFile } from '../../types';
import { parseCss } from './css';
import { parseGo } from './go';
import { parseHtml } from './html';
import { parseJsTs } from './jsTs';
import { parsePython } from './python';
import { parseVue } from './vue';

function emptyParsed(file: SourceFile): ParsedFile {
  return {
    path: file.path,
    language: file.language,
    loc: file.content.split('\n').length,
    imports: [],
    exports: [],
    calls: [],
    domSinks: [],
    jsxTexts: [],
    jsxElements: [],
    functions: [],
    comments: [],
    endpoints: [],
    routes: [],
    hasJsx: false,
  };
}

export const jsTsAdapter: LanguageParserAdapter = {
  id: 'parser.babel-js-ts',
  label: 'Babel Parser · JS/TS/JSX/TSX',
  extensions: ['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs'],
  supports(file) {
    return ['js', 'jsx', 'ts', 'tsx'].includes(file.language);
  },
  parse(file) {
    return parseJsTs(file);
  },
};

export const cssAdapter: LanguageParserAdapter = {
  id: 'parser.css-declarations',
  label: 'CSS 声明级解析器',
  extensions: ['.css', '.scss'],
  supports(file) {
    return file.language === 'css';
  },
  parse(file) {
    return parseCss(file);
  },
};

export const vueAdapter: LanguageParserAdapter = {
  id: 'parser.vue-sfc',
  label: 'Vue SFC · script / template / style 拆分',
  extensions: ['.vue'],
  supports(file) {
    return file.language === 'vue';
  },
  parse(file) {
    return parseVue(file);
  },
};

export const pythonAdapter: LanguageParserAdapter = {
  id: 'parser.python-static',
  label: 'Python 静态解析器（导入 / 路由 / 端点）',
  extensions: ['.py'],
  supports(file) {
    return file.language === 'python';
  },
  parse(file) {
    return parsePython(file);
  },
};

export const goAdapter: LanguageParserAdapter = {
  id: 'parser.go-static',
  label: 'Go 静态解析器（导入 / 导出 / 路由 / 端点）',
  extensions: ['.go'],
  supports(file) {
    return file.language === 'go';
  },
  parse(file) {
    return parseGo(file);
  },
};

export const htmlAdapter: LanguageParserAdapter = {
  id: 'parser.html-tags',
  label: 'HTML 标签与资源解析器',
  extensions: ['.html', '.htm'],
  supports(file) {
    return file.language === 'html';
  },
  parse(file) {
    return parseHtml(file);
  },
};

export const genericAdapter: LanguageParserAdapter = {
  id: 'parser.generic-text',
  label: '通用文本适配器（JSON / 规则 / SQL / Markdown）',
  extensions: ['*'],
  supports() {
    return true;
  },
  parse(file) {
    return emptyParsed(file);
  },
};
