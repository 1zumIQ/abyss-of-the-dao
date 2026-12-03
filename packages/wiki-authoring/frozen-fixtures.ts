import type { WorkspaceFrozenFixtures } from '../../tooling/verification/frozen-fixtures/workspaces.ts';

export default {
  codecs: {
    'packages/wiki-authoring/src/server/generation-operation.ts': 'Manual Wiki generation operation receipt v1',
    'packages/wiki-authoring/src/agent/generation.ts': 'Wiki generation Workflow input v1',
    'packages/wiki-authoring/src/agent/sdk.ts': 'Wiki SDK publication manifest v1',
    'packages/wiki-authoring/src/publication/workflow-input.ts':
      'Wiki publication Workflow input v1',
    'packages/wiki-authoring/src/publication/dataset-projection.ts': 'Wiki Workshop Dataset projection v1',
  },
} satisfies WorkspaceFrozenFixtures;
