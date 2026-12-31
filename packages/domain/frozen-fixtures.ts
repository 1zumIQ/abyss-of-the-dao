import type { WorkspaceFrozenFixtures } from '../../tooling/verification/frozen-fixtures/workspaces.ts';

export default {
  codecs: {
    'packages/domain/src/wiki-package-publication/index.ts': 'Wiki package publication answer v1',
    'packages/domain/src/dymod/key-registry.ts': 'dymod public key registry v1',
    'packages/domain/src/registry/artifact-download-capability.ts': 'download capability v1',
    'packages/domain/src/tavern/contracts.ts':
      'Tavern raw snapshot v1 and envelope v2-v7, host messages v1-v13, frame v1-v3 (plan V1/V2 read as plan V3)',
    'packages/domain/src/card-manifest/contracts.ts': 'card manifest v1 envelope, read beside v2 and normalized to the single core',
    'packages/domain/src/card-manifest/originals.ts': 'card originals document v1 and card originals part v1',
    'packages/domain/src/mod-content/draft-slices.ts':
      'draft slice v1/v2/v3 envelope and version-bound entry/ordering slice values',
    'packages/domain/src/mod-content/draft.ts': 'authoring draft v1/v2 to v3 migration + v3',
    'packages/domain/src/resolution/contracts.ts':
      'trusted catalog v1 read as v2 (script release entries; entry-content 4 release entries)',
    'packages/domain/src/submission/validation-snapshot.ts': 'validation snapshot v1/v2→v3',
    'packages/domain/src/submission/published-authoring-snapshot.ts': 'authoring snapshot v1/v2→v3',
    'packages/domain/src/submission/content.ts': 'submission content v1/v2→v3 + queue summary v1',
  },
} satisfies WorkspaceFrozenFixtures;
