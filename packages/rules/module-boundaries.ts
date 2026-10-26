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
  allowedEdges: {
    'rules.entry': ['domain.mod-content', 'rule-engine.engine', 'rules.tavern-projection'],
    'rules.findings': ['domain.mod-content'],
    'rules.manifest-semantics': ['domain.dymod', 'domain.mod-content', 'rules.findings'],
    'rules.submission': [
      'domain.assets',
      'domain.dymod',
      'domain.mod-content',
      'domain.opening',
      'domain.resolution',
      'domain.resource-references',
      'domain.submission',
      'domain.tavern',
      'rule-engine.engine',
      'rules.entry',
      'rules.findings',
    ],
    'rules.card-manifest-integrity': ['domain.card-manifest', 'domain.tavern'],
    'rules.opening': ['domain.opening'],
    'rules.tavern-apply': ['domain.dymod', 'domain.tavern', 'rules.tavern-projection', 'schema.canonical-json'],
    'rules.tavern-projection': ['domain.dymod', 'domain.tavern', 'rule-engine.engine'],
    'rules.transport': [
      'domain.crypto',
      'domain.dymod',
      'domain.registry',
      'domain.registry-limits',
      'domain.tavern',
      'rule-engine.engine',
      'schema.canonical-json',
    ],
    'rules.dymod-archive': [
      'domain.assets',
      'domain.dymod',
      'domain.dymod.archive',
      'domain.dymod.signing',
      'domain.mod-content',
      'domain.resolution',
      'domain.resource-references',
      'rules.manifest-semantics',
      'schema.canonical-json',
    ],
  },
  srcTopLevelRoots: ['packages/rules/src'],
  strictSourceRoots: ['packages/rules/src'],
} satisfies WorkspaceBoundaries;
