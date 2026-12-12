import type {
  DeepAuditAvailability,
  DeepAuditProvider,
  DeepAuditResponse,
  DeepAuditSlice,
  Finding,
} from '../types';
import { parseDeepAuditResponse } from './schema';

const PROXY_PATH = 'api/deep-audit';
const HEALTH_TIMEOUT_MS = 2500;
const AUDIT_TIMEOUT_MS = 65000;

function proxyUrl(): string {
  return new URL(PROXY_PATH, document.baseURI).toString();
}

function timeoutSignal(parent: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  return parent ? AbortSignal.any([parent, timeout]) : timeout;
}

export async function checkDeepAuditAvailability(signal?: AbortSignal): Promise<DeepAuditAvailability> {
  if (import.meta.env?.MODE === 'standalone') return { enabled: false };
  try {
    const response = await fetch(proxyUrl(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: timeoutSignal(signal, HEALTH_TIMEOUT_MS),
    });
    if (!response.ok) return { enabled: false };
    const data = (await response.json()) as { enabled?: unknown; model?: unknown };
    return {
      enabled: data.enabled === true,
      model: typeof data.model === 'string' ? data.model : undefined,
    };
  } catch {
    return { enabled: false };
  }
}

export class DeepAuditProxyError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export async function requestDeepAudit(
  slice: DeepAuditSlice,
  signal?: AbortSignal,
): Promise<DeepAuditResponse> {
  let response: Response;
  try {
    response = await fetch(proxyUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ projectFingerprint: slice.fingerprint, slice }),
      signal: timeoutSignal(signal, AUDIT_TIMEOUT_MS),
    });
  } catch (error) {
    throw new DeepAuditProxyError('network_unavailable', error instanceof Error ? error.message : '代理不可达');
  }
  const data = (await response.json().catch(() => null)) as
    | { ok?: boolean; result?: unknown; code?: string; message?: string }
    | null;
  if (!response.ok || !data?.ok) {
    throw new DeepAuditProxyError(data?.code ?? `http_${response.status}`, data?.message ?? '语义深诊暂不可用');
  }
  const parsed = parseDeepAuditResponse(data.result, slice);
  if (!parsed) throw new DeepAuditProxyError('invalid_result', '语义深诊返回结构不合法');
  return parsed;
}

/** 语义结论 → 现有 Finding：统一来源徽章、文件/行号、冲击波与契约链路。 */
export function toSemanticFindings(response: DeepAuditResponse): Finding[] {
  return response.findings.map((note, index) => ({
    id: `AI-SEM-${String(index + 1).padStart(2, '0')}:${note.file}:${note.line}:1`,
    ruleId: `AI-SEM-${String(index + 1).padStart(2, '0')}`,
    category: 'logic',
    cwe: note.cwe,
    severity: note.severity,
    confidence: note.confidence,
    title: note.title,
    detail: note.explanation,
    file: note.file,
    line: note.line,
    column: 1,
    excerpt: note.explanation.slice(0, 160),
    suggestion: note.fix || '按深诊结论补充服务端校验、状态同步或权限边界，并补充最小回归测试。',
    scope: { kind: 'file' },
    origin: 'semantic',
  }));
}

export const proxyDeepAuditProvider: DeepAuditProvider = {
  id: 'deep.proxy',
  label: '服务端语义深诊代理',
  requiresNetwork: true,
  async available() {
    return (await checkDeepAuditAvailability()).enabled;
  },
  audit(request, signal) {
    return requestDeepAudit(request.slice, signal);
  },
};
