import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    // Markdown representations read Data indexes and agent knowledge search
    // reads the catalog on the server; the agent tool registration is client
    // code; paths and content negotiation also run in the request proxy.
    runtimeKind: (key) => key === './markdown' || key === './agent-knowledge/server' ? 'server'
      : key === './agent-knowledge/client' ? 'client'
        : 'browser-safe',
    grouping: 'file',
  },
  allowedEdges: {
    'publishing.markdown': [
      'content.character.domain',
      'content.character.routes',
      'content.lore.domain',
      'content.lore.routes',
      'content.terms.domain',
      'content.versioning',
      'data.server',
      'publishing.paths',
    ],
    'publishing.paths': ['content.lore.domain', 'content.lore.routes', 'content.versioning'],
    'publishing.agent-knowledge-client': ['webmcp.registration', 'content.agent-knowledge'],
    'publishing.agent-knowledge-server': [
      'catalog-data.search',
      'catalog-data.server',
      'content.agent-knowledge',
      'content.character.domain',
      'content.character.routes',
      'content.lore.routes',
      'content.versioning',
      'data.search-metadata',
      'search.ranking',
    ],
  },
  srcTopLevelRoots: ['packages/publishing/src'],
  strictSourceRoots: ['packages/publishing/src'],
} satisfies WorkspaceBoundaries;
