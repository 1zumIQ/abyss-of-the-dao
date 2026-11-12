import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    // Projection hashes with Node crypto and the source reads PostgreSQL:
    // both run only in the Workshop server.
    runtimeKind: 'server',
    grouping: 'package',
  },
  allowedEdges: {
    'wiki-authoring': [
      'agent-runtime.conversation',
      'agent-runtime.model-retry',
      'agent-runtime.sandbox',
      'agent-runtime.sdk',
      'agent-runtime.settings',
      'agent-runtime.workspace',
      'assets.server',
      'blob.workshop',
      'content.images',
      'content.wiki-dataset',
      'content.workshop-identity',
      'content.workshop-search',
      'content.workshop-search-build',
      'database.workshop.contract',
      'database.workshop.schema',
      'domain.card-manifest',
      'domain.entry-content.facts',
      'domain.registry',
      'schema.canonical-json',
      'schema.canonical-json-identity',
      'schema.text',
      'schema.versioned-envelope',
      'search.build',
      'search.contracts',
    ],
  },
  srcTopLevelRoots: ['packages/wiki-authoring/src'],
  strictSourceRoots: ['packages/wiki-authoring/src'],
} satisfies WorkspaceBoundaries;
