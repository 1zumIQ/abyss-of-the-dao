import type { WorkspaceFrozenFixtures } from '../../tooling/verification/frozen-fixtures/workspaces.ts';

export default {
  sameBuildExceptions: {
    'packages/assets/src/server/image-normalizer-resource-harness.ts':
      'Local resource measurement harness: executes on import, same-process tree, no shipped bytes',
  },
} satisfies WorkspaceFrozenFixtures;
