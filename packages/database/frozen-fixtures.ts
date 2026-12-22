import type { WorkspaceFrozenFixtures } from '../../tooling/verification/frozen-fixtures/workspaces.ts';

export default {
  codecs: {
    'packages/database/src/workshop/cleanup-outbox/messages.ts':
      'asset expiry/GC/publication cleanup messages v1',
    'packages/database/src/workshop/schema-columns/index.ts':
      'database columns answer v1',
  },
} satisfies WorkspaceFrozenFixtures;
