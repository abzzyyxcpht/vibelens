import {
  getPreset,
  normalizeEndpointUrl,
  type ModelProviderConfig,
} from '../agent/providers';

export interface AgentChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AgentChatResponse {
  content: string;
  reasoning?: string;
  model: string;
  transport: 'proxy' | 'direct';
  latencyMs: number;
}

export interface ProviderTestResult {
  ok: boolean;
  latencyMs: number;
  transport?: 'proxy' | 'direct';
  model: string;
  detail: string;
}

function parseOpenAiPayload(payload: unknown): { content: string; reasoning?: string; model?: string } {
  const data = payload as {
    model?: string;
    choices?: {
      message?: {
        content?: string | { type?: string; text?: string }[];
        reasoning_content?: string;
      };
    }[];
  };
  const msg = data.choices?.[0]?.message;
  let content = '';
  if (typeof msg?.content === 'string') {
    content = msg.content;
  } else if (Array.isArray(msg?.content)) {
    content = msg.content
      .map((part) => (typeof part?.text === 'string' ? part.text : ''))
      .join('');
  }
  const reasoning = typeof msg?.reasoning_content === 'string' ? msg.reasoning_content : undefined;
  return { content: content.trim(), reasoning, model: data.model };
}

function parseAnthropicPayload(payload: unknown): { content: string; reasoning?: string; model?: string } {
  const data = payload as {
    model?: string;
    content?: { type?: string; text?: string; thinking?: string }[];
  };
  const blocks = Array.isArray(data.content) ? data.content : [];
  const text = blocks
    .filter((b) => b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('\n')
    .trim();
  const thinking = blocks
    .filter((b) => b.type === 'thinking' && typeof b.thinking === 'string')
    .map((b) => b.thinking)
    .join('\n')
    .trim();
  return { content: text, reasoning: thinking || undefined, model: data.model };
}

function friendlyHttpError(status: number, bodyText: string): string {
  const snippet = bodyText.slice(0, 140).replace(/\s+/g, ' ').trim();
  if (status === 401) return 'API 密钥无效或已过期（HTTP 401），请在设置中检查密钥。';
  if (status === 403) return '当前密钥无权访问该模型（HTTP 403），请确认账户权限或余额。';
  if (status === 404) return '接口地址或模型名称不存在（HTTP 404），请检查 Base URL 与 Model ID。';
  if (status === 429) return '模型服务触发限流或配额不足（HTTP 429），请稍后重试。';
  if (status >= 500) return `上游模型服务暂不可用（HTTP ${status}）。`;
  return `请求失败（HTTP ${status}）${snippet ? `：${snippet}` : ''}`;
}

async function callViaProxy(
  config: ModelProviderConfig,
  messages: AgentChatMessage[],
  signal?: AbortSignal,
): Promise<{ ok: true; data: AgentChatResponse } | { ok: false; unavailable: boolean; message: string }> {
  const started = performance.now();
  try {
    const response = await fetch('/api/agent-chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        protocol: config.protocol,
        baseUrl: config.baseUrl.trim(),
        apiKey: config.apiKey.trim(),
        model: config.model.trim(),
        temperature: config.temperature,
        maxTokens: config.maxTokens,
        messages,
      }),
      signal,
    });
    if (response.status === 404 || response.status === 405) {
      return { ok: false, unavailable: true, message: '同源中继未启用' };
    }
    const text = await response.text();
    type ProxyResponse = { ok?: boolean; content?: string; reasoning?: string; model?: string; message?: string };
    let parsed: ProxyResponse | null = null;
    try {
      parsed = JSON.parse(text) as ProxyResponse;
    } catch {
      parsed = null;
    }
    if (!response.ok || !parsed?.ok) {
      return {
        ok: false,
        unavailable: false,
        message: parsed?.message || friendlyHttpError(response.status, text),
      };
    }
    return {
      ok: true,
      data: {
        content: parsed.content ?? '',
        reasoning: parsed.reasoning,
        model: parsed.model || config.model.trim(),
        transport: 'proxy',
        latencyMs: Math.round(performance.now() - started),
      },
    };
  } catch (caught) {
    if (signal?.aborted) throw caught;
    return { ok: false, unavailable: true, message: '无法连接同源中继' };
  }
}

async function callDirect(
  config: ModelProviderConfig,
  messages: AgentChatMessage[],
  signal?: AbortSignal,
): Promise<AgentChatResponse> {
  const started = performance.now();
  const endpoint = normalizeEndpointUrl(config.baseUrl, config.protocol);
  if (!endpoint) throw new Error('请先填写有效的模型接口地址（Base URL）。');

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  let body: Record<string, unknown>;

  if (config.protocol === 'anthropic') {
    if (config.apiKey.trim()) headers['x-api-key'] = config.apiKey.trim();
    headers['anthropic-version'] = '2023-06-01';
    headers['anthropic-dangerous-direct-browser-access'] = 'true';
    const systemText = messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n\n');
    const chatMessages = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role, content: m.content }));
    body = {
      model: config.model.trim(),
      max_tokens: config.maxTokens,
      temperature: config.temperature,
      ...(systemText ? { system: systemText } : {}),
      messages: chatMessages,
    };
  } else {
    if (config.apiKey.trim()) headers.Authorization = `Bearer ${config.apiKey.trim()}`;
    body = {
      model: config.model.trim(),
      temperature: config.temperature,
      max_tokens: config.maxTokens,
      messages,
    };
  }

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal,
    });
  } catch (caught) {
    if (signal?.aborted) throw caught;
    const preset = getPreset(config.providerId);
    throw new Error(
      `直连 ${preset.name} 失败，可能受到浏览器跨域（CORS）限制或网络不可达。请确认服务运行状态，或切换连接模式为「自动兼容 / 同源中继」。`,
    );
  }

  const text = await response.text();
  if (!response.ok) {
    throw new Error(friendlyHttpError(response.status, text));
  }

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('上游返回了非 JSON 响应，请检查 Base URL 是否指向正确接口。');
  }

  const parsed = config.protocol === 'anthropic' ? parseAnthropicPayload(json) : parseOpenAiPayload(json);
  if (!parsed.content) {
    throw new Error('模型返回内容为空，请检查模型 ID 或稍后重试。');
  }

  return {
    content: parsed.content,
    reasoning: parsed.reasoning,
    model: parsed.model || config.model.trim(),
    transport: 'direct',
    latencyMs: Math.round(performance.now() - started),
  };
}

/**
 * 统一智能体对话调用入口：
 * - auto：非本地 localhost 优先走同源 `/api/agent-chat` 避开 CORS；不可用时自动无缝降级浏览器直连；
 * - proxy：强制走同源 `/api/agent-chat`；
 * - direct：直接从浏览器发起请求（适合 Ollama / OpenRouter / DeepSeek 等支持 CORS 的端点）。
 */
export async function sendAgentChat(
  config: ModelProviderConfig,
  messages: AgentChatMessage[],
  signal?: AbortSignal,
): Promise<AgentChatResponse> {
  const isLocalHost = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(config.baseUrl.trim());
  const canTryProxy =
    typeof window !== 'undefined' &&
    window.location.protocol !== 'file:' &&
    window.location.protocol !== 'vibelens:' &&
    !isLocalHost;

  if (config.transport === 'proxy') {
    const proxied = await callViaProxy(config, messages, signal);
    if (proxied.ok) return proxied.data;
    throw new Error(proxied.message);
  }

  if (config.transport === 'auto' && canTryProxy) {
    const proxied = await callViaProxy(config, messages, signal);
    if (proxied.ok) return proxied.data;
    if (!proxied.unavailable) throw new Error(proxied.message);
  }

  return callDirect(config, messages, signal);
}

/** 发送极简握手测试模型供应商配置是否连通。 */
export async function testAgentProvider(
  config: ModelProviderConfig,
  signal?: AbortSignal,
): Promise<ProviderTestResult> {
  const started = performance.now();
  try {
    const probeConfig: ModelProviderConfig = {
      ...config,
      maxTokens: 24,
      temperature: 0,
    };
    const res = await sendAgentChat(
      probeConfig,
      [
        { role: 'system', content: 'Reply with OK only.' },
        { role: 'user', content: 'ping' },
      ],
      signal,
    );
    return {
      ok: true,
      latencyMs: res.latencyMs,
      transport: res.transport,
      model: res.model,
      detail: `连接正常 · ${res.model} · ${res.latencyMs}ms（${res.transport === 'proxy' ? '同源中继' : '直连'}）`,
    };
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : '连接测试失败';
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - started),
      model: config.model.trim() || '未填写模型',
      detail: message,
    };
  }
}
