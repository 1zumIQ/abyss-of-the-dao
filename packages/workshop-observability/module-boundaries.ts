import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    // The failure contract, sanitizer and consented browser channel are
    // browser-safe; logging and the request reporter run on the server.
    runtimeKind: (key) => key === './server' || key.startsWith('./server/') ? 'server' : 'browser-safe',
    toId: 'capability-directory',
    grouping: 'directory',
    // The capturing reporter is a test-support entry, which only tests and their setup may import.
    skip: (key) => key.startsWith('./testing'),
  },
  testSupportEntries: [
    {
      id: 'workshop-observability.test.reporter',
      entryFile: 'packages/workshop-observability/testing/reporter.ts',
      importPath: '@daoyuan/workshop-observability/testing',
    },
    {
      id: 'workshop-observability.test.vitest-setup',
      entryFile: 'packages/workshop-observability/testing/vitest-setup.ts',
      importPath: '@daoyuan/workshop-observability/testing/vitest-setup',
    },
  ],
  entryFamilies: {
    'schema-entry-family': ['workshop-observability.failure', 'workshop-observability.server'],
  },
  allowedEdges: {
    'workshop-observability.failure': [
      'monitoring.browser-failure-channel',
      'monitoring.browser-failure-reports',
      'monitoring.failure-facts',
      'monitoring.failure-grouping',
      'monitoring.failure-reference',
      'monitoring.failure-report',
      'monitoring.recorded-failures',
      'monitoring.sentry',
    ],
    'workshop-observability.server': [
      'monitoring.failure-facts',
      'monitoring.failure-phase',
      'monitoring.failure-reference',
      'monitoring.invocation',
      'monitoring.recorded-failures',
      'workshop-observability.failure',
    ],
  },
  srcTopLevelRoots: ['packages/workshop-observability/src'],
  strictSourceRoots: ['packages/workshop-observability/src'],
} satisfies WorkspaceBoundaries;
