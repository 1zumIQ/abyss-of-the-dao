import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    // Resource-reference parsing runs only in server validation and authoring
    // mutations; .dymod compilation, archive containers and Ed25519 signing
    // are server operations.
    runtimeKind: (key) => key.startsWith('./resource-references')
      || key === './dymod/archive' || key === './dymod/compiler' || key === './dymod/signing'
      ? 'server'
      : 'browser-safe',
    toId: 'capability-directory',
    // Test fixtures are test-support entries, which only unit tests may import.
    skip: (key) => key.includes('/testing/'),
    idMap: {
      './registry/snapshot-limits': 'domain.registry-limits',
    },
    grouping: 'directory',
  },
  testSupportEntries: [
    {
      id: 'domain.test.solver-semantic-vectors',
      entryFile: 'packages/domain/src/resolution/testing/semantic-vectors.ts',
      importPath: '@daoyuan/domain/resolution/testing/semantic-vectors',
    },
    {
      id: 'domain.test.mod-content-fixtures',
      entryFile: 'packages/domain/src/mod-content/testing/fixtures.ts',
      importPath: '@daoyuan/domain/mod-content/testing/fixtures',
    },
    {
      id: 'domain.test.validation-fixtures',
      entryFile: 'packages/domain/src/submission/testing/validation-fixtures.ts',
      importPath: '@daoyuan/domain/submission/testing/validation-fixtures',
    },
    {
      id: 'domain.test.v52-partial-card-manifest',
      entryFile: 'packages/domain/src/card-manifest/testing/v52-partial-manifest.fixture.ts',
      importPath: '@daoyuan/domain/card-manifest/testing/v52-partial-manifest',
    },
  ],
  allowedEdges: {
    'domain.dymod': [
      'domain.registry-limits',
      'schema.canonical-json',
      'schema.versioned-envelope',
      'domain.mod-content',
      'content.images',
      'domain.opening',
      'domain.tavern',
      'schema.text',
    ],
    'domain.registry': [
      'content.versioning',
      'domain.assets',
      'domain.card-manifest',
      'domain.crypto',
      'domain.dymod',
      'domain.mod-content',
      'domain.opening',
      'domain.resolution',
      'domain.tavern',
      'domain.registry-limits',
      'schema.discord-avatar',
      'schema.versioned-envelope',
      'schema.canonical-json',
    ],
    'domain.assets': ['domain.mod-content', 'domain.dymod'],
    'domain.content-diff': ['domain.mod-content'],
    'domain.mod-content': ['content.images', 'domain.dymod', 'domain.opening', 'schema.text', 'schema.versioned-envelope'],
    'domain.resolution': ['domain.mod-content', 'content.versioning', 'domain.card-manifest', 'domain.tavern'],
    'domain.resource-references': ['domain.dymod', 'domain.mod-content'],
    'domain.submission': [
      'domain.assets',
      'domain.dymod',
      'domain.mod-content',
      'domain.opening',
      'domain.resolution',
      'domain.tavern',
      'schema.canonical-json',
      'schema.versioned-envelope',
    ],
    'domain.card-manifest': ['domain.tavern', 'content.versioning'],
    'domain.entry-index': ['domain.dymod', 'schema.versioned-envelope'],
    'domain.modal-asset': ['content.images', 'content.modal.asset', 'domain.dymod', 'schema.versioned-envelope'],
    'domain.opening': ['domain.dymod', 'schema.text', 'schema.versioned-envelope'],
    'domain.tavern': [
      'modal.embed.protocol',
      'content.images',
      'content.versioning',
      'domain.dymod',
      'domain.registry',
      'schema.canonical-json',
      'schema.versioned-envelope',
    ],
    'domain.dymod.archive': ['domain.dymod'],
    'domain.dymod.compiler': [
      'domain.assets',
      'domain.dymod',
      'domain.mod-content',
      'domain.resolution',
      'domain.resource-references',
      'domain.submission',
      'schema.canonical-json',
    ],
    'domain.dymod.signing': ['domain.dymod', 'schema.canonical-json'],
  },
  entryFamilies: {
    'i18n-core-entry-family': ['domain.opening'],
    'schema-entry-family': ['domain.assets', 'domain.content-diff', 'domain.resolution', 'domain.card-manifest'],
  },
  srcTopLevelRoots: ['packages/domain/src'],
  strictSourceRoots: ['packages/domain/src'],
} satisfies WorkspaceBoundaries;
