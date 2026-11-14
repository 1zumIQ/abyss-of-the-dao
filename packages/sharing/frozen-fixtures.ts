import type { WorkspaceFrozenFixtures } from '../../tooling/verification/frozen-fixtures/workspaces.ts';

export default {
  codecs: {
    'packages/sharing/src/server/share-repository.ts': 'share legacy + v2',
  },
} satisfies WorkspaceFrozenFixtures;
