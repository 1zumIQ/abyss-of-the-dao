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
      'content.wiki-dataset',
      'database.workshop.contract',
      'database.workshop.schema',
      'schema.canonical-json-identity',
      'schema.versioned-envelope',
    ],
  },
  srcTopLevelRoots: ['packages/wiki-authoring/src'],
  strictSourceRoots: ['packages/wiki-authoring/src'],
} satisfies WorkspaceBoundaries;
