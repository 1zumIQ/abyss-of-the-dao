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
  privateAreas: [
    // Per-kind Draft-to-submission normalization.
    { id: 'domain.submission.kinds', sourceRoot: 'packages/domain/src/submission/kinds', runtimeKind: 'browser-safe' },
  ],
  allowedEdges: {
    'domain.dymod': [
      'domain.registry-limits',
      'schema.base64',
      'schema.canonical-json',
      'schema.versioned-envelope',
      'domain.entry-content',
      'domain.entry-content.facts',
      'domain.mod-content',
      'content.images',
      'content.workshop-identity',
      'domain.opening',
      'domain.tavern',
      'schema.text',
    ],
    'domain.registry': [
      'content.images',
      'content.versioning',
      'content.workshop-identity',
      'domain.assets',
      'domain.card-manifest',
      'crypto.ed25519',
      'crypto.errors',
      'crypto.sha256',
      'domain.dymod',
      'domain.entry-content',
      'domain.entry-content.facts',
      'domain.mod-content',
      'domain.opening',
      'domain.resolution',
      'domain.tavern',
      'domain.registry-limits',
      'schema.base64',
      'schema.discord-avatar',
      'schema.versioned-envelope',
      'schema.canonical-json',
    ],
    'domain.assets': ['domain.mod-content', 'domain.dymod', 'domain.entry-content.resource'],
    'domain.content-diff': ['domain.entry-content', 'domain.mod-content'],
    'domain.entry-content': ['domain.mod-content'],
    'domain.entry-content.facts': ['content.wiki-dataset'],
    'domain.entry-content.draft-content': ['content.images', 'domain.mod-content'],
    'domain.entry-content.resource': ['domain.entry-content', 'domain.mod-content'],
    'domain.entry-content.kind-content': [
      'content.images',
      'domain.dymod',
      'domain.mod-content',
      'schema.canonical-json',
      'schema.text',
    ],
    'domain.mod-content': [
      'content.workshop-identity',
      'domain.entry-content.resource',
      'domain.dymod',
      'domain.entry-content',
      'domain.entry-content.facts',
      'domain.opening',
      'schema.base64',
      'schema.text',
      'schema.versioned-envelope',
    ],
    'domain.resolution': [
      'domain.entry-content',
      'domain.mod-content',
      'content.versioning',
      'content.workshop-identity',
      'domain.card-manifest',
      'domain.tavern',
    ],
    'domain.resource-references': [
      'domain.entry-content.resource',
      'domain.dymod',
      'domain.entry-content',
      'domain.entry-content.facts',
      'domain.mod-content',
    ],
    'domain.submission': [
      'content.workshop-identity',
      'domain.assets',
      'domain.entry-content.resource',
      'domain.entry-content.facts',
      'domain.dymod',
      'domain.entry-content',
      'domain.mod-content',
      'domain.opening',
      'domain.resolution',
      'domain.submission.kinds',
      'domain.tavern',
      'schema.canonical-json',
      'schema.versioned-envelope',
    ],
    'domain.submission.kinds': ['domain.entry-content'],
    'domain.card-manifest': [
      'crypto.sha256',
      'domain.tavern',
      'domain.entry-content',
      'content.versioning',
      'content.workshop-identity',
    ],
    'domain.entry-index': [
      'domain.dymod',
      'domain.entry-content',
      'schema.text',
      'schema.versioned-envelope',
    ],
    'domain.modal-asset': [
      'content.images',
      'content.modal.asset',
      'domain.dymod',
      'domain.entry-content',
      'schema.versioned-envelope',
    ],
    'domain.opening': ['domain.dymod', 'schema.text', 'schema.versioned-envelope'],
    'domain.tavern': [
      'modal.embed.protocol',
      'content.images',
      'content.versioning',
      'content.workshop-identity',
      'domain.dymod',
      'domain.entry-content',
      'domain.registry',
      'schema.canonical-json',
      'schema.versioned-envelope',
    ],
    'domain.dymod.archive': ['domain.dymod'],
    'domain.dymod.compiler': [
      'domain.assets',
      'domain.dymod',
      'domain.entry-content',
      'domain.entry-content.facts',
      'domain.mod-content',
      'domain.resolution',
      'domain.resource-references',
      'domain.submission',
      'schema.canonical-json',
      'schema.versioned-envelope',
    ],
    'domain.dymod.signing': ['domain.dymod', 'schema.base64', 'schema.canonical-json'],
  },
  entryFamilies: {
    'schema-entry-family': ['domain.assets', 'domain.content-diff', 'domain.resolution', 'domain.card-manifest'],
    // The entry-content owner reaches its own vocabulary and per-kind bodies.
    'entry-kind-behavior': [
      'domain.entry-content',
      'domain.entry-content.draft-content',
      'domain.entry-content.facts',
      'domain.entry-content.resource',
      'domain.submission.kinds',
    ],
    'entry-kind-host-abi': ['domain.tavern'],
  },
  entryFamilyTargets: {
    // The live kind vocabulary and the per-kind bodies are reached only by
    // per-kind behavior; every other area, frozen contract modules included,
    // reaches kinds through the versioned entry-content and facts entries.
    // Each workspace registers its own behavior areas as members.
    'entry-kind-behavior': [
      'domain.entry-content.draft-content',
      'domain.entry-content.kind-content',
      'domain.entry-content.kinds',
    ],
    // Tavern host-ABI areas compose versioned per-kind bodies, never the live list.
    'entry-kind-host-abi': ['domain.entry-content.kind-content'],
  },
  exclusiveEntryFamilies: ['entry-kind-behavior', 'entry-kind-host-abi'],
  // Script Review stays a sibling: per-kind behavior never depends on it.
  forbiddenImports: { families: { 'entry-kind-behavior': ['@daoyuan/script-review'] } },
  srcTopLevelRoots: ['packages/domain/src'],
  strictSourceRoots: ['packages/domain/src'],
} satisfies WorkspaceBoundaries;
