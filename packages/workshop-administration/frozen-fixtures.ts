import type { WorkspaceFrozenFixtures } from '../../tooling/verification/frozen-fixtures/workspaces.ts';

export default {
  codecs: {
    'packages/workshop-administration/src/domain/wiki-queue.ts':
      'Wiki generation reply v1 and v2 with nullable writing settings',
    'packages/workshop-administration/src/domain/cleanup.ts':
      'cleanup lists (current-only page projections; shipped bytes rejected), shipped reprocess replies, v1 command and audit codecs',
  },
} satisfies WorkspaceFrozenFixtures;
