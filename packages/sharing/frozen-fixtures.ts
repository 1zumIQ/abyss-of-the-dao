import type { WorkspaceFrozenFixtures } from '../../tooling/verification/frozen-fixtures/workspaces.ts';

export default {
  codecs: {
    'packages/sharing/src/og/wiki-subjects.ts': 'Wiki entry card RPC v1',
    'packages/sharing/src/server/share-repository.ts': 'share v2 and v3',
  },
} satisfies WorkspaceFrozenFixtures;
