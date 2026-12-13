import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    // Projection hashes with Node crypto, the source reads PostgreSQL and the
    // summary Agent is a Durable Object: all run only in the Workshop server.
    runtimeKind: 'server',
    grouping: 'package',
  },
  allowedEdges: {
    'wiki-authoring': [
      'agent-runtime.attempt-agent',
      'agent-runtime.conversation',
      'agent-runtime.model-access',
      'agent-runtime.model-retry',
      'agent-runtime.published-sdk',
      'agent-runtime.sandbox',
      'agent-runtime.sdk',
      'agent-runtime.settings',
      'agent-runtime.usage',
      'agent-runtime.workspace',
      'assets.server',
      'blob.workshop',
      'content.images',
      'content.search',
      'content.wiki-dataset',
      'content.workshop-identity',
      'content.workshop-search',
      'content.workshop-search-build',
      'database.workshop.contract',
      'database.workshop.schema',
      'domain.card-manifest',
      'effect-kit.ports',
      'effect-kit.run',
      'domain.entry-content.facts',
      'domain.mod-content',
      'domain.registry',
      'schema.canonical-json',
      'schema.canonical-json-identity',
      'schema.text',
      'schema.versioned-envelope',
      'search.contracts',
    ],
  },
  srcTopLevelRoots: ['packages/wiki-authoring/src'],
  strictSourceRoots: ['packages/wiki-authoring/src'],
} satisfies WorkspaceBoundaries;
