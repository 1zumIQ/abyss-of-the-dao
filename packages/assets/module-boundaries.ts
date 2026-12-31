import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    // Upload, attachment, normalization and cleanup operations run on the server.
    runtimeKind: 'server',
    toId: 'capability-directory',
    grouping: 'directory',
    skip: (key) => key.startsWith('./testing/'),
    areaRoots: ['packages/assets/src/server'],
  },
  testSupportEntries: [
    {
      id: 'assets.test.image-normalizer',
      entryFile: 'packages/assets/testing/image-normalizer.ts',
      importPath: '@daoyuan/assets/testing/image-normalizer',
    },
    {
      id: 'assets.test.memory-blob-platform',
      entryFile: 'packages/assets/testing/memory-blob-platform.ts',
      importPath: '@daoyuan/assets/testing/memory-blob-platform',
    },
  ],
  allowedEdges: {
    'assets.server': [
      'effect-kit.failure',
      'effect-kit.ports',
      'effect-kit.run',
      'monitoring.expected-rejection',
      'domain.entry-content.resource',
      'schema.canonical-json',
      'schema.text',
      'blob.workshop',
      'blob.workshop.server',
      'content.images',
      'content.workshop-identity',
      'database.workshop.cleanup-outbox',
      'database.workshop.contract',
      'database.workshop.schema',
      'domain.assets',
      'domain.dymod',
      'domain.mod-content',
      'domain.normalized-image',
      'workshop-governance.identity.domain',
      'workshop-governance.identity.server',
    ],
  },
  strictSourceRoots: ['packages/assets/src'],
} satisfies WorkspaceBoundaries;
