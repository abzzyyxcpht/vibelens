import { handleDeepAudit } from '../../server/deepAuditHandler';

interface EdgeOneContext {
  request: Request;
  env?: Record<string, string | undefined>;
}

/** EdgeOne Pages Functions 适配：文件路径即 /api/deep-audit。 */
export async function onRequest(context: EdgeOneContext): Promise<Response> {
  return handleDeepAudit(context.request, context.env ?? {});
}
