import type { WorkspaceFrozenFixtures } from '../../tooling/verification/frozen-fixtures/workspaces.ts';

export default {
  codecs: {
    'packages/review/src/domain/feedback.ts': 'validation report v1 variants',
    'packages/review/src/domain/contracts.ts': 'review feedback/decision v1',
    'packages/review/src/domain/transport.ts':
      'review detail/section/raw-entry/diff and desk queue current-only (queue v1 changed in place; shipped bytes rejected); decision v1 to v2 English labels',
  },
} satisfies WorkspaceFrozenFixtures;
