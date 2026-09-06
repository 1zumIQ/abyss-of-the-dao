import { getWikiAgentKnowledgeSearchPageResponse } from '@/modules/catalog/agent-knowledge/server/http';

export async function GET(request: Request): Promise<Response> {
  return getWikiAgentKnowledgeSearchPageResponse(request);
}
