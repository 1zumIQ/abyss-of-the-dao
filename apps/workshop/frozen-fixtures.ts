import type { WorkspaceFrozenFixtures } from '../../tooling/verification/frozen-fixtures/workspaces.ts';

export default {
  codecs: {
    'apps/workshop/src/app/workshop/api/configurations/_lib/retirement.ts':
      'retirement response v1',
    'apps/workshop/src/platform/dymod-keys/signing-config.ts': 'signing keyring config v1',
    'apps/workshop/src/app/workshop/_lib/wiki-package-publication.ts':
      'Wiki package publication answer v1',
    'apps/workshop/tooling/testing/http/public-route-registry-fixture-file.ts':
      'route registry fixture v1 (through public readers)',
  },
} satisfies WorkspaceFrozenFixtures;
