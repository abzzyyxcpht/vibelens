import { handleAgentChat } from '../../server/agentChatHandler';

interface EdgeOneContext {
  request: Request;
}

/** EdgeOne Pages Functions 适配：文件路径即 /api/agent-chat。 */
export async function onRequest(context: EdgeOneContext): Promise<Response> {
  return handleAgentChat(context.request);
}
