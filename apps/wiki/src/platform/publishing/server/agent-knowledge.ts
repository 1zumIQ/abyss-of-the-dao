import 'server-only';

import {
  createAgentKnowledgeSearch,
  type AgentKnowledgeFailureReporter,
} from '@daoyuan/publishing/agent-knowledge/server';
import { logWikiServerFailure } from '@daoyuan/wiki-observability/server';
import { wikiCatalog, wikiCatalogSearchAssets, wikiCatalogSource } from '@/platform/catalog';

import { servesAgentKnowledge } from './agent-output';

const knowledge = createAgentKnowledgeSearch({
  catalog: { ...wikiCatalogSource, getLoreIndexData: wikiCatalog.getLoreIndexData },
  searchAssets: wikiCatalogSearchAssets,
  onDegrade: (error) => {
    logWikiServerFailure({
      event: 'wiki_agent_knowledge_degraded',
      operation: 'search_agent_knowledge',
      reason: 'index-unusable',
    }, error, 'warning');
  },
});

const reportFailure: AgentKnowledgeFailureReporter = (error, level) => logWikiServerFailure({
  event: 'wiki_agent_knowledge_failure',
  operation: 'search_agent_knowledge',
}, error, level);

/** Wiki's agent knowledge search, served while its agent-friendly flag is on. */
export const wikiAgentKnowledge = Object.freeze({
  isEnabled: servesAgentKnowledge,
  reportFailure,
  search: knowledge.search,
  searchPage: knowledge.searchPage,
});
