import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    // Failure logging and request-failure projection run on the server; the
    // consented browser channel and route reporting are client code; the
    // Sentry event sanitizer serves both. Wiki binds the Sentry SDK.
    runtimeKind: (key) => key === './server' ? 'server'
      : key.startsWith('./client') ? 'client'
        : 'browser-safe',
    toId: 'capability-directory',
    grouping: 'directory',
  },
  allowedEdges: {
    'wiki-observability.client': [
      'monitoring.browser-failure-channel',
      'monitoring.browser-failure-reports',
      'monitoring.failure-facts',
      'monitoring.failure-reference',
      'monitoring.failure-report',
      'ui.route-error',
      'effect-kit.ports',
      'effect-kit.run',
    ],
    'wiki-observability.sentry': ['monitoring.failure-reference', 'monitoring.recorded-failures', 'monitoring.sentry'],
    'wiki-observability.server': [
      'monitoring.failure-grouping',
      'monitoring.failure-phase',
      'monitoring.failure-record',
      'monitoring.failure-reference',
      'monitoring.response-lifecycle',
    ],
  },
  srcTopLevelRoots: ['packages/wiki-observability/src'],
  strictSourceRoots: ['packages/wiki-observability/src'],
} satisfies WorkspaceBoundaries;
