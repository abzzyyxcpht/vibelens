import { normalizeEndpointUrl, type ModelProtocol } from '../src/core/agent/providers';

const MAX_BODY_BYTES = 128 * 1024;
const TIMEOUT_MS = 45_000;

interface RelayMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface RelayPayload {
  protocol?: ModelProtocol;
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  temperature?: number;
  maxTokens?: number;
  messages?: RelayMessage[];
}

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get('origin');
  return {
    'Access-Control-Allow-Origin': origin ?? '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept',
    'Cache-Control': 'no-store',
  };
}

function json(request: Request, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders(request) },
  });
}

function isAllowedUpstream(rawUrl: string): { ok: true; url: URL } | { ok: false; reason: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: 'Base URL 格式无效' };
  }
  const host = parsed.hostname.toLowerCase();
  const isLocal = host === 'localhost' || host === '127.0.0.1';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocal)) {
    return { ok: false, reason: '仅允许 https:// 接口或本机 http://localhost 服务' };
  }
  if (
    host === '169.254.169.254' ||
    host === 'metadata.google.internal' ||
    /^10\.\d+\.\d+\.\d+$/.test(host) ||
    /^192\.168\.\d+\.\d+$/.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+$/.test(host)
  ) {
    return { ok: false, reason: '禁止访问内网或云元数据地址' };
  }
  return { ok: true, url: parsed };
}

function parseOpenAi(payload: unknown): { content: string; reasoning?: string; model?: string } {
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
  if (typeof msg?.content === 'string') content = msg.content;
  else if (Array.isArray(msg?.content)) {
    content = msg.content.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('');
  }
  return {
    content: content.trim(),
    reasoning: typeof msg?.reasoning_content === 'string' ? msg.reasoning_content : undefined,
    model: data.model,
  };
}

function parseAnthropic(payload: unknown): { content: string; reasoning?: string; model?: string } {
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

/** 通用 OpenAI / Anthropic 兼容对话同源中继：消除浏览器 CORS 障碍，不记录或落盘用户密钥。 */
export async function handleAgentChat(request: Request): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(request) });
  }
  if (request.method !== 'POST') {
    return json(request, 405, { ok: false, message: '仅支持 POST 请求' });
  }
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > MAX_BODY_BYTES) {
    return json(request, 413, { ok: false, message: '请求体超过 128 KB 上限' });
  }
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) {
    return json(request, 413, { ok: false, message: '请求体超过 128 KB 上限' });
  }

  let body: RelayPayload;
  try {
    body = JSON.parse(raw) as RelayPayload;
  } catch {
    return json(request, 400, { ok: false, message: '请求体不是有效 JSON' });
  }

  const protocol: ModelProtocol = body.protocol === 'anthropic' ? 'anthropic' : 'openai';
  const model = typeof body.model === 'string' ? body.model.trim() : '';
  const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const endpoint = normalizeEndpointUrl(typeof body.baseUrl === 'string' ? body.baseUrl : '', protocol);

  if (!endpoint || !model || messages.length === 0) {
    return json(request, 400, { ok: false, message: '缺少有效的 Base URL、模型名称或对话消息' });
  }

  const checked = isAllowedUpstream(endpoint);
  if (!checked.ok) {
    return json(request, 400, { ok: false, message: checked.reason });
  }

  const temperature =
    typeof body.temperature === 'number' && Number.isFinite(body.temperature)
      ? Math.max(0, Math.min(1.5, body.temperature))
      : 0.15;
  const maxTokens =
    typeof body.maxTokens === 'number' && Number.isFinite(body.maxTokens)
      ? Math.max(24, Math.min(8192, Math.round(body.maxTokens)))
      : 2048;

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  let upstreamPayload: Record<string, unknown>;

  if (protocol === 'anthropic') {
    if (apiKey) headers['x-api-key'] = apiKey;
    headers['anthropic-version'] = '2023-06-01';
    const systemText = messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n\n');
    const chatMessages = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role, content: m.content }));
    upstreamPayload = {
      model,
      max_tokens: maxTokens,
      temperature,
      ...(systemText ? { system: systemText } : {}),
      messages: chatMessages,
    };
  } else {
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    upstreamPayload = {
      model,
      temperature,
      max_tokens: maxTokens,
      messages,
    };
  }

  try {
    const upstream = await fetch(checked.url.toString(), {
      method: 'POST',
      headers,
      body: JSON.stringify(upstreamPayload),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await upstream.text();
    if (!upstream.ok) {
      const snippet = text.slice(0, 140).replace(/\s+/g, ' ').trim();
      return json(request, upstream.status, {
        ok: false,
        message: `上游接口返回 HTTP ${upstream.status}${snippet ? `：${snippet}` : ''}`,
      });
    }
    const parsedJson = JSON.parse(text) as unknown;
    const extracted = protocol === 'anthropic' ? parseAnthropic(parsedJson) : parseOpenAi(parsedJson);
    if (!extracted.content) {
      return json(request, 502, { ok: false, message: '上游模型返回内容为空' });
    }
    return json(request, 200, {
      ok: true,
      content: extracted.content,
      reasoning: extracted.reasoning,
      model: extracted.model || model,
    });
  } catch (caught) {
    const isTimeout = caught instanceof Error && caught.name === 'TimeoutError';
    return json(request, isTimeout ? 504 : 502, {
      ok: false,
      message: isTimeout ? '模型响应超时，请稍后重试' : '无法连接到上游模型供应商，请检查网络或地址',
    });
  }
}
