import { getAgentKnowledgeSearchPageResponse } from '@daoyuan/publishing/agent-knowledge/server';
import { wikiAgentKnowledge } from '@/platform/publishing/server/agent-knowledge';

export async function GET(request: Request): Promise<Response> {
  return getAgentKnowledgeSearchPageResponse(request, {
    isEnabled: wikiAgentKnowledge.isEnabled,
    search: wikiAgentKnowledge.searchPage,
  });
}
