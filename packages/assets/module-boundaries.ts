import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    // Upload, attachment, normalization and cleanup operations run on the server.
    runtimeKind: 'server',
    toId: 'capability-directory',
    grouping: 'directory',
    areaRoots: ['packages/assets/src/server'],
  },
  allowedEdges: {
    'assets.server': [
      'blob.workshop',
      'data.image-normalizer',
      'database.workshop.cleanup-outbox',
      'database.workshop.contract',
      'database.workshop.schema',
      'domain.assets',
      'domain.mod-content',
      'schema.versioned-envelope',
      'workshop-governance.identity.domain',
      'workshop-governance.identity.server',
    ],
  },
  srcTopLevelRoots: ['packages/assets/src'],
  strictSourceRoots: ['packages/assets/src'],
} satisfies WorkspaceBoundaries;
