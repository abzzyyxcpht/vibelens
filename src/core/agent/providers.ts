export type ModelProtocol = 'openai' | 'anthropic';
export type ModelTransport = 'auto' | 'proxy' | 'direct';

export interface ProviderPreset {
  id: string;
  name: string;
  region: string;
  protocol: ModelProtocol;
  baseUrl: string;
  defaultModel: string;
  models: string[];
  requiresKey: boolean;
  hint: string;
}

export interface ModelProviderConfig {
  providerId: string;
  protocol: ModelProtocol;
  baseUrl: string;
  model: string;
  apiKey: string;
  transport: ModelTransport;
  temperature: number;
  maxTokens: number;
  rememberSecret: boolean;
}

const DEFAULT_OLLAMA_HOST = 'localhost';
const DEFAULT_OLLAMA_PORT = 11434;

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    region: '国内直连',
    protocol: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    requiresKey: true,
    hint: '兼容 OpenAI 协议，支持 DeepSeek-V3 与 R1 推理模型。',
  },
  {
    id: 'volcengine',
    name: '豆包 · 火山方舟',
    region: '国内直连',
    protocol: 'openai',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    defaultModel: 'doubao-seed-1-6-250615',
    models: ['doubao-seed-1-6-250615', 'doubao-1-5-pro-32k-250115'],
    requiresKey: true,
    hint: '可填写模型名或火山方舟接入点 ID（ep-...）。',
  },
  {
    id: 'dashscope',
    name: '通义千问 · DashScope',
    region: '国内直连',
    protocol: 'openai',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
    models: ['qwen-plus', 'qwen-max', 'qwen3-coder-plus'],
    requiresKey: true,
    hint: '阿里云百炼 OpenAI 兼容模式，推荐 Qwen3-Coder / Qwen-Plus。',
  },
  {
    id: 'siliconflow',
    name: '硅基流动 · SiliconFlow',
    region: '国内聚合',
    protocol: 'openai',
    baseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'Qwen/Qwen2.5-Coder-32B-Instruct',
    models: ['Qwen/Qwen2.5-Coder-32B-Instruct', 'deepseek-ai/DeepSeek-V3', 'deepseek-ai/DeepSeek-R1'],
    requiresKey: true,
    hint: '多开源代码模型高速聚合，支持浏览器直连与同源中继。',
  },
  {
    id: 'zhipu',
    name: '智谱 GLM',
    region: '国内直连',
    protocol: 'openai',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4-plus',
    models: ['glm-4-plus', 'glm-4-flash', 'glm-4.5'],
    requiresKey: true,
    hint: '智谱开放平台 OpenAI 兼容接口。',
  },
  {
    id: 'moonshot',
    name: 'Kimi · Moonshot',
    region: '国内直连',
    protocol: 'openai',
    baseUrl: 'https://api.moonshot.cn/v1',
    defaultModel: 'kimi-k2-0711-preview',
    models: ['kimi-k2-0711-preview', 'moonshot-v1-32k'],
    requiresKey: true,
    hint: '长上下文代码推理表现稳定。',
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    region: '国际',
    protocol: 'openai',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.5-flash',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro'],
    requiresKey: true,
    hint: 'Google 官方 OpenAI 兼容端点，免费层额度适合日常代码审查。',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    region: '国际',
    protocol: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4.1-mini',
    models: ['gpt-4.1-mini', 'gpt-4.1', 'gpt-4o'],
    requiresKey: true,
    hint: '标准 OpenAI Chat Completions 协议。',
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    region: '国际',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-sonnet-4-20250514',
    models: ['claude-sonnet-4-20250514', 'claude-3-7-sonnet-20250219'],
    requiresKey: true,
    hint: '原生 Anthropic Messages 协议，建议配合同源中继使用。',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    region: '国际聚合',
    protocol: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'anthropic/claude-sonnet-4',
    models: ['anthropic/claude-sonnet-4', 'openai/gpt-4.1-mini', 'deepseek/deepseek-chat-v3-0324'],
    requiresKey: true,
    hint: '统一网关接入 Claude / GPT / DeepSeek，原生支持 CORS 直连。',
  },
  {
    id: 'ollama',
    name: 'Ollama 私有模型',
    region: '私有部署',
    protocol: 'openai',
    baseUrl: `http://${DEFAULT_OLLAMA_HOST}:${DEFAULT_OLLAMA_PORT}/v1`,
    defaultModel: 'qwen2.5-coder:7b',
    models: ['qwen2.5-coder:7b', 'deepseek-r1:8b', 'llama3.1:8b'],
    requiresKey: false,
    hint: '免密钥连接私有 Ollama 服务，确保已开启对应模型。',
  },
  {
    id: 'custom',
    name: '自定义兼容接口',
    region: '任意兼容网关',
    protocol: 'openai',
    baseUrl: '',
    defaultModel: '',
    models: [],
    requiresKey: false,
    hint: '兼容 OneAPI / NewAPI / 校内算力平台 / 企业私有网关。',
  },
];

const CONFIG_KEY = 'vibelens.modelProvider.v1';
const SECRET_STORAGE_KEY = 'vibelens.modelProvider.secret.v1';

export function getPreset(providerId: string): ProviderPreset {
  return PROVIDER_PRESETS.find((item) => item.id === providerId) ?? PROVIDER_PRESETS[0];
}

export function defaultModelConfig(providerId = 'deepseek'): ModelProviderConfig {
  const preset = getPreset(providerId);
  return {
    providerId: preset.id,
    protocol: preset.protocol,
    baseUrl: preset.baseUrl,
    model: preset.defaultModel,
    apiKey: '',
    transport: 'auto',
    temperature: 0.15,
    maxTokens: 2048,
    rememberSecret: false,
  };
}

/**
 * 智能端点归一化：
 * 允许用户填写根域名、`/v1`、`/api/v3` 或完整 `/chat/completions` / `/messages` 路径，绝不重复拼接。
 */
export function normalizeEndpointUrl(rawBaseUrl: string, protocol: ModelProtocol): string {
  const trimmed = rawBaseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (protocol === 'anthropic') {
    if (/\/messages$/i.test(trimmed)) return trimmed;
    if (/\/v\d+$/i.test(trimmed)) return `${trimmed}/messages`;
    return `${trimmed}/v1/messages`;
  }
  if (/\/chat\/completions$/i.test(trimmed)) return trimmed;
  if (/\/(v\d+[a-z]*|v\d+[a-z]*\/openai|openai|compatible-mode\/v\d+|paas\/v\d+|api\/v\d+)$/i.test(trimmed)) {
    return `${trimmed}/chat/completions`;
  }
  return `${trimmed}/v1/chat/completions`;
}

export function isProviderReady(config: ModelProviderConfig): boolean {
  const preset = getPreset(config.providerId);
  if (!config.baseUrl.trim() || !config.model.trim()) return false;
  if (!preset.requiresKey) return true;
  return config.apiKey.trim().length > 0;
}

export function providerSummaryLabel(config: ModelProviderConfig): string {
  const preset = getPreset(config.providerId);
  if (!isProviderReady(config)) return '内置确定性修复引擎';
  return `${preset.name} · ${config.model.trim()}`;
}

export function loadModelProviderConfig(): ModelProviderConfig {
  const fallback = defaultModelConfig('deepseek');
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(CONFIG_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<ModelProviderConfig>;
    const providerId = typeof parsed.providerId === 'string' ? parsed.providerId : fallback.providerId;
    const preset = getPreset(providerId);
    const rememberSecret = Boolean(parsed.rememberSecret);
    let apiKey = '';
    try {
      apiKey =
        (rememberSecret ? window.localStorage.getItem(SECRET_STORAGE_KEY) : null) ??
        window.sessionStorage.getItem(SECRET_STORAGE_KEY) ??
        '';
    } catch {
      apiKey = '';
    }
    return {
      providerId: preset.id,
      protocol: parsed.protocol === 'anthropic' ? 'anthropic' : 'openai',
      baseUrl: typeof parsed.baseUrl === 'string' ? parsed.baseUrl : preset.baseUrl,
      model: typeof parsed.model === 'string' ? parsed.model : preset.defaultModel,
      apiKey,
      transport:
        parsed.transport === 'proxy' || parsed.transport === 'direct' ? parsed.transport : 'auto',
      temperature:
        typeof parsed.temperature === 'number' && Number.isFinite(parsed.temperature)
          ? Math.max(0, Math.min(1.5, parsed.temperature))
          : 0.15,
      maxTokens:
        typeof parsed.maxTokens === 'number' && Number.isFinite(parsed.maxTokens)
          ? Math.max(256, Math.min(8192, Math.round(parsed.maxTokens)))
          : 2048,
      rememberSecret,
    };
  } catch {
    return fallback;
  }
}

export function saveModelProviderConfig(config: ModelProviderConfig): void {
  if (typeof window === 'undefined') return;
  const sanitized = {
    providerId: config.providerId,
    protocol: config.protocol,
    baseUrl: config.baseUrl.trim(),
    model: config.model.trim(),
    transport: config.transport,
    temperature: config.temperature,
    maxTokens: config.maxTokens,
    rememberSecret: config.rememberSecret,
  };
  try {
    window.localStorage.setItem(CONFIG_KEY, JSON.stringify(sanitized));
    const trimmedKey = config.apiKey.trim();
    if (trimmedKey) {
      window.sessionStorage.setItem(SECRET_STORAGE_KEY, trimmedKey);
      if (config.rememberSecret) window.localStorage.setItem(SECRET_STORAGE_KEY, trimmedKey);
      else window.localStorage.removeItem(SECRET_STORAGE_KEY);
    } else {
      window.sessionStorage.removeItem(SECRET_STORAGE_KEY);
      window.localStorage.removeItem(SECRET_STORAGE_KEY);
    }
  } catch {
    /* 隐私模式或受限环境跳过持久化 */
  }
}

export function clearModelProviderSecret(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(SECRET_STORAGE_KEY);
    window.localStorage.removeItem(SECRET_STORAGE_KEY);
  } catch {
    /* 忽略清理异常 */
  }
}
