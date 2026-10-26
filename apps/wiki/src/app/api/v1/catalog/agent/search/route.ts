import { getAgentKnowledgeSearchResponse } from '@daoyuan/publishing/agent-knowledge/server';
import { wikiAgentKnowledge } from '@/platform/publishing/server/agent-knowledge';

export async function GET(request: Request): Promise<Response> {
  return getAgentKnowledgeSearchResponse(request, wikiAgentKnowledge);
}
