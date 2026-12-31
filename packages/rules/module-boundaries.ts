import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    // Submission rulesets analyze frozen snapshots on the server only, as do
    // the verified .dymod archive build and read operations.
    runtimeKind: (key) => key === './submission' || key.startsWith('./submission/') || key === './dymod-archive'
      ? 'server'
      : 'browser-safe',
    toId: 'capability-directory',
    // Test fixtures are test-support entries, which only unit tests may import.
    skip: (key) => key.startsWith('./testing/'),
    grouping: 'directory',
  },
  testSupportEntries: [
    {
      id: 'rules.test.dymod-archive-fixtures',
      entryFile: 'packages/rules/testing/dymod-archive-fixtures.ts',
      importPath: '@daoyuan/rules/testing/dymod-archive-fixtures',
    },
  ],
  privateAreas: [
    // The server archive verifier and the browser transport use the same strict ZIP reader.
    { id: 'rules.dymod-archive.zip', sourceRoot: 'packages/rules/src/dymod-archive/zip', runtimeKind: 'browser-safe' },
    // Manifest relationships over the entry documents the archive decoded.
    { id: 'rules.manifest-semantics', sourceRoot: 'packages/rules/src/manifest-semantics', runtimeKind: 'browser-safe' },
    // Per-kind content validation, installability and publication constraints.
    { id: 'rules.entry.kinds', sourceRoot: 'packages/rules/src/entry/kinds', runtimeKind: 'browser-safe' },
    // Per-kind Tavern projection and installability.
    { id: 'rules.tavern-projection.kinds', sourceRoot: 'packages/rules/src/tavern-projection/kinds', runtimeKind: 'browser-safe' },
    // Per-kind marker source resolution of the Tavern apply rules.
    { id: 'rules.tavern-apply.kinds', sourceRoot: 'packages/rules/src/tavern-apply/kinds', runtimeKind: 'browser-safe' },
  ],
  allowedEdges: {
    'rules.entry': [
      'domain.entry-content',
      'domain.entry-content.facts',
      'domain.entry-patch',
      'rule-engine.engine',
      'rules.entry.kinds',
      'rules.tavern-projection',
    ],
    'rules.entry.kinds': [
      'domain.entry-content',
      'domain.entry-content.facts',
      'domain.mod-content',
      'rules.tavern-projection',
    ],
    'rules.findings': ['domain.mod-content', 'i18n.core', 'domain.dymod', 'schema.json-pointer'],
    'rules.manifest-semantics': [
      'content.workshop-identity',
      'domain.dymod',
      'domain.entry-content',
      'domain.entry-content.facts',
      'domain.mod-content',
      'domain.normalized-image',
      'rules.entry.kinds',
      'rules.findings',
    ],
    'rules.submission': [
      'domain.dymod',
      'domain.dymod.compiler',
      'domain.entry-content',
      'domain.entry-content.facts',
      'domain.entry-patch',
      'domain.mod-content',
      'domain.opening',
      'domain.resolution',
      'domain.resource-references',
      'domain.submission',
      'domain.tavern',
      'rule-engine.engine',
      'rules.entry',
      'rules.findings',
      'schema.json-pointer',
      'schema.text',
    ],
    'rules.card-manifest-integrity': [
      'content.versioning',
      'content.workshop-identity',
      'domain.card-manifest',
      'domain.tavern',
      'domain.mod-content',
      'domain.resolution',
      'schema.text',
    ],
    'rules.opening': ['content.versioning', 'domain.opening', 'schema.canonical-json'],
    'rules.tavern-apply': ['domain.dymod', 'domain.tavern', 'rules.tavern-apply.kinds', 'rules.tavern-projection'],
    'rules.tavern-apply.kinds': [
      'content.workshop-identity',
      'domain.dymod',
      'domain.tavern',
      'rules.tavern-projection',
      'schema.canonical-json',
    ],
    'rules.tavern-projection': [
      'domain.entry-content.facts',
      'domain.tavern',
      'rule-engine.engine',
      'rules.tavern-projection.kinds',
    ],
    'rules.tavern-projection.kinds': ['domain.dymod', 'domain.entry-content', 'domain.tavern', 'schema.canonical-json'],
    'rules.dymod-archive.zip': ['domain.dymod', 'effect-kit.ports'],
    'rules.transport': [
      'domain.card-manifest',
      'rules.dymod-archive.zip',
      'effect-kit.ports',
      'effect-kit.run',
      'content.workshop-identity',
      'crypto.ed25519',
      'crypto.errors',
      'crypto.sha256',
      'domain.dymod',
      'domain.entry-content',
      'domain.entry-content.facts',
      'domain.entry-patch',
      'domain.registry',
      'domain.registry-limits',
      'domain.resolution',
      'domain.tavern',
      'rule-engine.engine',
      'schema.base64',
      'schema.canonical-json',
      'schema.deep-freeze',
      'schema.owned-bytes',
    ],
    'rules.dymod-archive': [
      'rules.dymod-archive.zip',
      'effect-kit.ports',
      'effect-kit.run',
      'content.workshop-identity',
      'domain.dymod',
      'domain.dymod.archive',
      'domain.dymod.signing',
      'domain.entry-content.facts',
      'domain.mod-content',
      'domain.resolution',
      'rules.manifest-semantics',
      'schema.canonical-json',
      'schema.deep-freeze',
      'schema.origin',
      'schema.text',
    ],
  },
  entryFamilies: {
    'entry-kind-behavior': ['rules.entry.kinds', 'rules.tavern-apply.kinds', 'rules.tavern-projection.kinds'],
  },
  strictSourceRoots: ['packages/rules/src'],
} satisfies WorkspaceBoundaries;
