import type { WorkspaceFrozenFixtures } from '../../tooling/verification/frozen-fixtures/workspaces.ts';

export default {
  codecs: {
    'packages/review/src/domain/feedback.ts': 'validation report v1 variants',
    'packages/review/src/domain/contracts.ts': 'review feedback/decision v1',
  },
} satisfies WorkspaceFrozenFixtures;
