import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

const root = 'packages/publication/src';

export default {
  packageEntries: {
    // The release lifecycle model is browser-safe; publication persistence,
    // execution and Workflow steps run on the server.
    runtimeKind: (key) => key.startsWith('./domain') ? 'browser-safe' : 'server',
    toId: 'capability-directory',
    // Artifact and persistence fixtures are test support rather than runtime entries.
    skip: (key) => key.startsWith('./testing/'),
    grouping: 'directory',
    areaRoots: [`${root}/domain`, `${root}/server`, `${root}/workflow`],
  },
  testSupportEntries: [
    {
      id: 'publication.test.artifact-fixtures',
      entryFile: 'packages/publication/testing/artifact-fixtures.ts',
      importPath: '@daoyuan/publication/testing/artifact-fixtures',
    },
    {
      id: 'publication.test.persistence-fixture',
      entryFile: 'packages/publication/testing/persistence-fixture.ts',
      importPath: '@daoyuan/publication/testing/persistence-fixture',
    },
  ],
  allowedEdges: {
    'publication.domain': [
      'content.workshop-identity',
      'domain.entry-content',
      'domain.entry-content.facts',
      'domain.entry-patch',
      'domain.mod-content',
      'domain.submission',
      'domain.dymod',
      'domain.assets',
      'domain.card-manifest',
      'domain.normalized-image',
      'domain.resolution',
      'rule-engine.engine',
      'i18n.core',
    ],
    'publication.workflow': [
      'effect-kit.ports',
      'effect-kit.run',
      'monitoring.tracing',
      'publication.domain',
      'publication.server',
      'workshop-observability.failure',
      'workshop-observability.server',
    ],
    'publication.server': [
      'effect-kit.ports',
      'effect-kit.run',
      'content.workshop-identity',
      'domain.entry-content.resource',
      'assets.server',
      'blob.workshop',
      'blob.workshop.server',
      'database.workshop.cleanup-outbox',
      'database.workshop.contract',
      'database.workshop.schema',
      'domain.assets',
      'domain.card-manifest',
      'domain.dymod',
      'domain.dymod.compiler',
      'domain.dymod.signing',
      'domain.entry-content',
      'domain.entry-content.facts',
      'domain.mod-content',
      'domain.normalized-image',
      'domain.resolution',
      'domain.submission',
      'publication.domain',
      'rules.dymod-archive',
      'schema.canonical-json',
      'schema.canonical-json-identity',
      'schema.deep-freeze',
      'schema.text',
      'workshop-governance.identity.domain',
      'workshop-governance.identity.server',
      'workshop-observability.failure',
      'workshop-observability.server',
    ],
  },
  entryFamilies: {
    'schema-entry-family': ['publication.domain'],
  },
  // Script Review stays a sibling: Publication never depends on it.
  forbiddenImports: { workspace: ['@daoyuan/script-review'] },
  srcTopLevelRoots: [root],
  strictSourceRoots: [root],
} satisfies WorkspaceBoundaries;
