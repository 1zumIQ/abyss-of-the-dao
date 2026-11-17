import type { WorkspaceFrozenFixtures } from '../../tooling/verification/frozen-fixtures/workspaces.ts';

export default {
  codecs: {
    'packages/validation/src/domain/contracts.ts': 'validation report v1 variants',
    'packages/validation/src/domain/workflow.ts': 'workflow input/result v1',
  },
} satisfies WorkspaceFrozenFixtures;
