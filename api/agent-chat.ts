import { handleAgentChat } from '../server/agentChatHandler';

export const config = { runtime: 'edge' };

export default function handler(request: Request): Promise<Response> {
  return handleAgentChat(request);
}
