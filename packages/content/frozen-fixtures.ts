import type { WorkspaceFrozenFixtures } from '../../tooling/verification/frozen-fixtures/workspaces.ts';

export default {
  codecs: {
    'packages/content/src/character/registry/registry.ts': 'applause registry flat v1 + v2',
    'packages/content/src/terms/index/term-index-codec.ts': 'term index flat v1/v2 + envelope v3',
    'packages/content/src/workshop-search/index.ts': 'Workshop search manifest v1 + partitioned v2',
    'packages/content/src/wiki-dataset/index.ts':
      'Wiki Dataset pointer, catalog, manifest, editorial document and Workshop catalog indexes v1, builtin entry document v1–v2, catalog pointer advance and result v1',
  },
} satisfies WorkspaceFrozenFixtures;
