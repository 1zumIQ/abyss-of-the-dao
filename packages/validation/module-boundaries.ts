import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

const root = 'packages/validation/src';

export default {
  packageEntries: {
    // Run contracts and author transport are browser-safe; snapshot
    // admission, execution, catalog acquisition and Workflow steps run on
    // the server.
    runtimeKind: (key) => key.startsWith('./domain') ? 'browser-safe' : 'server',
    toId: 'capability-directory',
    // The static trusted catalog is test support, which only unit tests may import.
    skip: (key) => key.startsWith('./testing/'),
    grouping: 'directory',
    areaRoots: [`${root}/domain`, `${root}/resolution/server`, `${root}/server`, `${root}/workflow`],
  },
  testSupportEntries: [
    {
      id: 'validation.test.static-catalog',
      entryFile: 'packages/validation/testing/static-catalog.ts',
      importPath: '@daoyuan/validation/testing/static-catalog',
    },
  ],
  allowedEdges: {
    'validation.resolution.server': [
      'effect-kit.ports',
      'effect-kit.run',
      'content.workshop-identity',
      'card-data.manifests',
      'content.versioning',
      'database.workshop.contract',
      'database.workshop.schema',
      'domain.entry-content',
      'domain.entry-patch',
      'domain.resolution',
      'schema.deep-freeze',
      'schema.text',
    ],
    'validation.server': [
      'domain.content-diff.computation',
      'domain.entry-patch',
      'schema.deep-freeze',
      'content.workshop-identity',
      'domain.entry-content.resource',
      'assets.server',
      'domain.dymod',
      'database.workshop.cleanup-outbox',
      'database.workshop.contract',
      'database.workshop.schema',
      'domain.assets',
      'domain.mod-content',
      'domain.resolution',
      'domain.submission',
      'effect-kit.ports',
      // Rule deadlines and execution time run on an injected Effect runner's clock.
      'effect-kit.run',
      'monitoring.effect',
      'monitoring.failure-phase',
      'rule-engine.engine',
      'rules.findings',
      'rules.submission',
      'schema.canonical-json',
      'schema.canonical-json-identity',
      'validation.domain',
      'validation.resolution.server',
      'workshop-governance.identity.domain',
      'workshop-governance.identity.server',
      'workshop-observability.server',
    ],
    'validation.domain': [
      'monitoring.expected-rejection',
      'domain.dymod',
      'domain.mod-content',
      'rule-engine.engine',
      'rules.findings',
      'schema.versioned-envelope',
    ],
    'validation.workflow': [
      'effect-kit.ports',
      'effect-kit.run',
      'database.workshop.contract',
      'validation.domain',
      'validation.server',
      'workshop-observability.server',
    ],
  },
  // Submission admission admits no analysis; Script Review admits its own attempts.
  forbiddenImports: { workspace: ['@daoyuan/script-review'] },
  srcTopLevelRoots: [root],
  strictSourceRoots: [root],
} satisfies WorkspaceBoundaries;
