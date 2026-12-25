import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    // Markdown representations read Data indexes and agent knowledge search
    // reads the catalog on the server; the agent tool registration is client
    // code; paths and content negotiation also run in the request proxy.
    runtimeKind: (key) => key === './markdown' || key === './agent-knowledge/server' ? 'server'
      : key === './agent-knowledge/ui' ? 'client'
        : 'browser-safe',
    grouping: 'file',
  },
  privateAreas: [
    { id: 'publishing.agent-knowledge-paths', sourceRoot: 'packages/publishing/src/agent-knowledge/paths.ts', runtimeKind: 'browser-safe' },
    { id: 'publishing.agent-knowledge-ui-tools', sourceRoot: 'packages/publishing/src/agent-knowledge/ui/tools.ts', runtimeKind: 'browser-safe' },
  ],
  allowedEdges: {
    'publishing.markdown': [
      'effect-kit.ports',
      'effect-kit.run',
      'content.character.domain',
      'content.character.routes',
      'content.fortune.domain',
      'content.fortune.routes',
      'content.lore.domain',
      'content.lore.routes',
      'content.terms.domain',
      'content.terms.markdown-text',
      'content.versioning',
      'data.server-catalog',
      'publishing.paths',
      'content.wiki-dataset',
      'content.workshop-identity',
    ],
    'publishing.paths': ['content.fortune.domain', 'content.fortune.routes', 'content.versioning'],
    'publishing.agent-knowledge-client': ['effect-kit.ports', 'effect-kit.run', 'publishing.agent-knowledge-contracts', 'publishing.agent-knowledge-paths'],
    'publishing.agent-knowledge-contracts': [
      'publishing.agent-knowledge-paths',
      'content.character.domain',
      'content.lore.domain',
      'content.versioning',
      'schema.base64',
      'schema.versioned-envelope',
    ],
    'publishing.agent-knowledge-paths': ['content.character.routes', 'content.lore.domain', 'content.lore.routes', 'content.versioning'],
    'publishing.agent-knowledge-ui': ['effect-kit.ports', 'effect-kit.run', 'webmcp.model-context', 'publishing.agent-knowledge-ui-tools'],
    'publishing.agent-knowledge-ui-tools': ['webmcp.registration', 'publishing.agent-knowledge-client', 'publishing.agent-knowledge-contracts'],
    'publishing.agent-knowledge-server': [
      'effect-kit.ports',
      'effect-kit.run',
      'data.search',
      'data.server-catalog',
      'monitoring.failure-reference',
      'content.lore.domain',
      'publishing.agent-knowledge-contracts',
      'content.character.domain',
      'content.character.routes',
      'content.lore.routes',
      'content.search',
      'content.versioning',
      'content.wiki-dataset',
      'search.provider',
      'search.ranking',
    ],
  },
  strictSourceRoots: ['packages/publishing/src'],
} satisfies WorkspaceBoundaries;
