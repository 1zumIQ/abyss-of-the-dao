import type { WorkspaceFrozenFixtures } from '../../tooling/verification/frozen-fixtures/workspaces.ts';

export default {
  codecs: {
    'packages/data/src/applause/applause-character-registry.ts': 'public registry flat v1 + v2',
    'packages/data/src/artifacts.ts': 'published builtin gallery v1 and Lore index v2–v3',
    'packages/data/src/term-summaries/contracts.ts': 'term summary v2 (flat v1 retired)',
  },
} satisfies WorkspaceFrozenFixtures;
