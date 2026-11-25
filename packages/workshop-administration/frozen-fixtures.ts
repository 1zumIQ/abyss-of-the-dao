import type { WorkspaceFrozenFixtures } from '../../tooling/verification/frozen-fixtures/workspaces.ts';

export default {
  codecs: {
    'packages/workshop-administration/src/domain/cleanup.ts':
      'cleanup lists (current-only page projections; shipped bytes rejected), shipped reprocess replies, v1 command and audit codecs',
    'packages/workshop-administration/src/domain/contracts.ts':
      'card manifest administration response v1',
  },
} satisfies WorkspaceFrozenFixtures;
