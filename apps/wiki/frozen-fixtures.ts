import type { WorkspaceFrozenFixtures } from '../../tooling/verification/frozen-fixtures/workspaces.ts';

export default {
  codecs: {
    'apps/wiki/src/features/fortune/contracts.ts': 'fortune descriptions v1',
    'apps/wiki/src/features/modal/navigation/modal-history.ts':
      'legacy scalar, session v1/v2 and scalar storage legacy/v1',
    'apps/wiki/src/features/modal/navigation/route-path.ts': 'route path legacy + v1',
    'apps/wiki/src/features/preferences/preference-storage-codecs.ts':
      'favorites (legacy/v1 names to v2 IDs)/version/portrait (legacy v1-v3)/image',
    'apps/wiki/src/features/preferences/migration/preference-migration.ts':
      'migration payload v1/v2 names to v3 IDs (frozen base64url bytes)',
    'apps/wiki/src/features/preferences/migration/storage-codecs.ts':
      'migration timestamp/dismissed legacy + v1',
    'apps/wiki/src/platform/providers/cloudflare/catalog-pointer/index.ts':
      'Wiki catalog pointer Durable Object state v1',
  },
} satisfies WorkspaceFrozenFixtures;
