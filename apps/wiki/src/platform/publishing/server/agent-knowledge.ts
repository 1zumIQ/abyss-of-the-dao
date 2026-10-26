import 'server-only';

import { createAgentKnowledgeSearch } from '@daoyuan/publishing/agent-knowledge/server';
import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';
import { wikiCatalog, wikiCatalogSearchAssets } from '@/platform/catalog';

const knowledge = createAgentKnowledgeSearch({
  catalog: wikiCatalog,
  searchAssets: wikiCatalogSearchAssets,
});

/** Wiki's agent knowledge search, served while its agent-friendly flag is on. */
export const wikiAgentKnowledge = Object.freeze({
  isEnabled: () => isAgentFriendlyEnabled(process.env),
  search: knowledge.search,
  searchPage: knowledge.searchPage,
});
