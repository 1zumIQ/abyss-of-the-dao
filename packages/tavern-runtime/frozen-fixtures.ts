import type { WorkspaceFrozenFixtures } from '../../tooling/verification/frozen-fixtures/workspaces.ts';

export default {
  codecs: {
    'packages/tavern-runtime/src/entrypoint/binding-write-slot.ts':
      'origin-wide Workshop binding write reservation v1',
    'packages/tavern-runtime/src/domain/durable-state.ts':
      'Tavern ledger v1-v5 and the retired component selection v1',
  },
} satisfies WorkspaceFrozenFixtures;
