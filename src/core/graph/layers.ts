import type { LayerId, ParsedFile, SourceFile } from '../types';
import { basename, isEntryPath } from '../utils/path';

const EXTERNAL_TOKENS = new Set(['api', 'apis', 'integrations', 'clients', 'client', 'sdk', 'external', 'gateway', 'proxy']);
const DATA_TOKENS = new Set([
  'data',
  'db',
  'database',
  'databases',
  'storage',
  'store',
  'stores',
  'state',
  'models',
  'model',
  'schema',
  'schemas',
  'repositories',
  'repository',
]);
const UI_TOKENS = new Set(['components', 'component', 'pages', 'page', 'app', 'views', 'view', 'layouts', 'layout', 'ui', 'screens', 'widgets']);
const LOGIC_TOKENS = new Set(['lib', 'libs', 'services', 'service', 'hooks', 'utils', 'util', 'core', 'domain', 'features', 'helpers']);

const EXTERNAL_SDKS = [
  '@supabase/supabase-js',
  'firebase',
  '@firebase/app',
  'axios',
  'stripe',
  '@stripe/stripe-js',
  'openai',
  '@anthropic-ai/sdk',
  'socket.io-client',
  '@tanstack/react-query',
];

export interface LayerDecision {
  layer: LayerId;
  reason: string;
}

function directoryTokens(path: string): string[] {
  const segments = path.toLowerCase().split('/');
  segments.pop();
  return segments;
}

function hasExternalSdk(parsed: ParsedFile | null): boolean {
  if (!parsed) return false;
  return parsed.imports.some((item) => EXTERNAL_SDKS.some((sdk) => item.specifier === sdk || item.specifier.startsWith(`${sdk}/`)));
}

function hasNetworkCall(parsed: ParsedFile | null): boolean {
  if (!parsed) return false;
  return parsed.calls.some(
    (call) =>
      call.callee === 'fetch' ||
      call.callee.startsWith('axios.') ||
      call.callee.startsWith('http.Get') ||
      call.callee.startsWith('http.Post') ||
      call.callee.endsWith('.postMessage'),
  );
}

function hasStorageCall(parsed: ParsedFile | null): boolean {
  if (!parsed) return false;
  return parsed.calls.some((call) =>
    /localStorage\.|sessionStorage\.|indexedDB\.|\.setItem\(|\.getItem\(|supabase\.from|firestore\(|sql\.Open|gorm\.Open/.test(
      call.callee,
    ),
  );
}

/** 四层建筑模型判定，返回可审计理由。 */
export function classifyLayer(file: SourceFile, parsed: ParsedFile | null): LayerDecision {
  const tokens = directoryTokens(file.path);
  const name = basename(file.path).toLowerCase();

  if (file.language === 'html' || file.language === 'css' || isEntryPath(file.path) || name === 'index.html') {
    return { layer: 'ui', reason: 'HTML / CSS / 应用入口，直接面向渲染层' };
  }

  const externalToken = tokens.find((token) => EXTERNAL_TOKENS.has(token));
  if (externalToken) {
    return { layer: 'external', reason: `路径段 “${externalToken}” 指向外部服务边界` };
  }

  const dataToken = tokens.find((token) => DATA_TOKENS.has(token));
  if (dataToken) {
    return { layer: 'data', reason: `路径段 “${dataToken}” 承担持久化 / 状态职责` };
  }

  const isBackendLang = file.language === 'python' || file.language === 'go';
  const uiToken = tokens.find((token) => UI_TOKENS.has(token) && !(isBackendLang && token === 'app'));
  if (uiToken || parsed?.hasJsx) {
    return {
      layer: 'ui',
      reason: uiToken ? `路径段 “${uiToken}” 属于视图层` : '文件包含 JSX，直接产出界面',
    };
  }

  const logicToken = tokens.find((token) => LOGIC_TOKENS.has(token));
  if (logicToken) {
    if (hasExternalSdk(parsed)) {
      return { layer: 'external', reason: `“${logicToken}” 模块引入外部服务 SDK，作为连接层` };
    }
    if (hasNetworkCall(parsed)) {
      return { layer: 'external', reason: `“${logicToken}” 模块执行网络请求，作为外部出口` };
    }
    return { layer: 'logic', reason: `路径段 “${logicToken}” 承载业务编排` };
  }

  if (hasExternalSdk(parsed) || hasNetworkCall(parsed)) {
    return { layer: 'external', reason: '模块直接引用外部 SDK 或发起网络调用' };
  }
  if (hasStorageCall(parsed)) {
    return { layer: 'data', reason: '模块直接读写本地存储或数据库接口' };
  }

  return { layer: 'logic', reason: '未命中视图 / 存储 / 外部边界特征，归入业务逻辑' };
}
