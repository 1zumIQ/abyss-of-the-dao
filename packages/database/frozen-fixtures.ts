import type { WorkspaceFrozenFixtures } from '../../tooling/verification/frozen-fixtures/workspaces.ts';

export default {
  codecs: {
    'packages/database/src/workshop/cleanup-outbox/messages.ts':
      'asset expiry/GC/publication cleanup messages v1',
  },
} satisfies WorkspaceFrozenFixtures;
