import type { WorkspaceFrozenFixtures } from '../../tooling/verification/frozen-fixtures/workspaces.ts';

export default {
  codecs: {
    'packages/embed/src/protocol/regional-denial.ts': 'pre-ready regional denial v1',
    'packages/embed/src/protocol/embed-messages.ts': 'embed message flat v1 + v2',
  },
} satisfies WorkspaceFrozenFixtures;
