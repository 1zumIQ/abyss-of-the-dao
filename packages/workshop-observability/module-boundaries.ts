import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    // The failure contract, sanitizer and consented browser channel are
    // browser-safe; logging and the request reporter run on the server.
    runtimeKind: (key) => key === './server' || key.startsWith('./server/') ? 'server' : 'browser-safe',
    toId: 'capability-directory',
    grouping: 'directory',
  },
  entryFamilies: {
    'schema-entry-family': ['workshop-observability.failure', 'workshop-observability.server'],
  },
  allowedEdges: {
    'workshop-observability.failure': ['monitoring.browser-failure-channel', 'monitoring.failure-reference', 'monitoring.failure-report', 'monitoring.sentry'],
    'workshop-observability.server': [
      'monitoring.failure-phase',
      'monitoring.failure-reference',
      'monitoring.invocation',
      'workshop-observability.failure',
    ],
  },
  srcTopLevelRoots: ['packages/workshop-observability/src'],
  strictSourceRoots: ['packages/workshop-observability/src'],
} satisfies WorkspaceBoundaries;
