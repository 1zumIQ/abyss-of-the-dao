import { getAgentKnowledgeSearchPageResponse } from '@daoyuan/publishing/agent-knowledge/server';
import { wikiAgentKnowledge } from '@/platform/publishing/server/agent-knowledge';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

export function GET(request: Request): Promise<Response> {
  return runPromise(portStep(() => getAgentKnowledgeSearchPageResponse(request, {
      isEnabled: wikiAgentKnowledge.isEnabled,
      search: wikiAgentKnowledge.searchPage,
    })));
}
