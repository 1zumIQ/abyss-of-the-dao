import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    // Table definitions carry no runtime capability; the contract and
    // connection mechanisms run on the server; migration tooling runs in Node
    // build and operator tasks.
    runtimeKind: (key) => key.startsWith('./tooling/') ? 'build'
      : key === './workshop/schema' ? 'browser-safe'
        : 'server',
    toId: (key, target) => key.startsWith('./tooling/')
      ? 'database.tooling.workshop'
      : `database.${target.replace(/^packages\/database\/src\//u, '').replace(/\/[^/]+$/u, '').replaceAll('/', '.')}`,
    // The PGlite harness is test support, which only unit tests may import.
    skip: (key) => key.startsWith('./testing/'),
    grouping: 'directory',
  },
  testSupportEntries: [
    {
      id: 'database.test.workshop-file-database',
      entryFile: 'packages/database/testing/workshop/file-database.ts',
      importPath: '@daoyuan/database/testing/workshop/file-database',
    },
    {
      id: 'database.test.workshop-fixtures',
      entryFile: 'packages/database/testing/workshop/fixtures.ts',
      importPath: '@daoyuan/database/testing/workshop/fixtures',
    },
    {
      id: 'database.test.workshop-query-log',
      entryFile: 'packages/database/testing/workshop/query-log.ts',
      importPath: '@daoyuan/database/testing/workshop/query-log',
    },
    {
      id: 'database.test.workshop-pglite',
      entryFile: 'packages/database/testing/workshop/pglite.ts',
      importPath: '@daoyuan/database/testing/workshop/pglite',
    },
  ],
  allowedEdges: {
    'database.workshop.contract': [
      'database.workshop.schema',
      'schema.workshop-runtime-environment',
    ],
    'database.workshop.server': [
      'database.workshop.contract',
      'effect-kit.ports',
      'effect-kit.run',
      'monitoring.effect',
      'monitoring.failure-phase',
    ],
    'database.workshop.schema-columns': [
      'database.workshop.contract',
      'database.workshop.schema',
      'effect-kit.ports',
      'schema.versioned-envelope',
    ],
    'database.tooling.workshop': ['database.workshop.contract', 'database.workshop.schema', 'monitoring.failure-limits'],
    'database.workshop.cleanup-outbox': [
      'database.workshop.contract',
      'effect-kit.ports',
      'effect-kit.run',
      'database.workshop.schema',
      'schema.versioned-envelope',
      'workshop-observability.failure',
    ],
  },
  additionalSourceRoots: ['packages/database/tooling'],
  srcTopLevelRoots: ['packages/database/src'],
  strictSourceRoots: ['packages/database/src'],
} satisfies WorkspaceBoundaries;
