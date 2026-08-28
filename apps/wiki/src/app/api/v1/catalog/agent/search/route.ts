import { getWikiAgentKnowledgeSearchResponse } from '@/modules/catalog/agent-knowledge/server/http';

export async function GET(request: Request): Promise<Response> {
  return getWikiAgentKnowledgeSearchResponse(request);
}
