import { handleDeepAudit } from '../server/deepAuditHandler';

export const config = { runtime: 'edge' };

export default function handler(request: Request): Promise<Response> {
  return handleDeepAudit(request, process.env);
}
