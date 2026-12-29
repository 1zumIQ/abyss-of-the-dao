import type { WorkspaceFrozenFixtures } from '../../tooling/verification/frozen-fixtures/workspaces.ts';

export default {
  codecs: {
    'packages/registry/src/client/lkg-cache.ts': 'LKG pointer v1',
    'packages/registry/src/domain/contracts.ts':
      'Registry queries v1, package and exact release details v4 (EC 4 and 5), entries current-only v4, relations and targets current-only v2',
    'packages/registry/src/domain/cursor.ts': 'list/targets cursor v1 (bound fingerprint)',
    'packages/registry/src/domain/download-rankings.ts': 'download rankings 4 codec v1',
    'packages/registry/src/domain/favorite-packages.ts': 'Workshop package favorites browser v1',
    'packages/registry/src/domain/metadata-queue-message.ts': 'metadata queue v1',
    'packages/registry/src/domain/snapshot-publication.ts':
      'publication source v1-v3→v4 (zero preset and script counts)',
    'packages/registry/src/server/publication/persistence.ts': 'publication failure v1',
  },
} satisfies WorkspaceFrozenFixtures;
