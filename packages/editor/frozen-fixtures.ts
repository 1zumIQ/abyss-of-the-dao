import type { WorkspaceFrozenFixtures } from '../../tooling/verification/frozen-fixtures/workspaces.ts';

export default {
  codecs: {
    'packages/editor/src/authoring/domain/editor-read-model.ts':
      'entry list HTTP current-only v2 and entry read current-only v3; resource source v1',
  },
} satisfies WorkspaceFrozenFixtures;
