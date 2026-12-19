import type { WorkspaceFrozenFixtures } from '../../tooling/verification/frozen-fixtures/workspaces.ts';

export default {
  codecs: {
    'packages/publication/src/domain/attempt.ts': 'attempt/lease v1',
    'packages/publication/src/domain/build-plan.ts': 'build plan v1-v4',
    'packages/publication/src/domain/build.ts':
      'build v1-v5 (retains historical nested plan/manifest shapes)',
    'packages/publication/src/domain/execution.ts':
      'publication execution and Registry Queue handoff',
    'packages/publication/src/domain/release.ts': 'package release v1-v7 (v1-v6 hold additions only)',
    'packages/publication/src/domain/shared.ts': 'publication failure v1',
  },
} satisfies WorkspaceFrozenFixtures;
