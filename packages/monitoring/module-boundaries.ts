import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    runtimeKind: (key) => key === './sentry' || key === './sentry-event' || key === './sentry-error-data' || key === './sentry-collection'
      || key === './redaction'
      || key === './browser-failure-reports' || key === './failure-facts' || key === './failure-grouping'
      || key === './client-module' || key === './recorded-failures' || key === './repeated-failures' || key === './request-failure'
      || key === './browser-failure-channel' || key === './request-lifetime' || key === './failure-limits' || key === './failure-reference'
      || key === './failure-report'
      || key === './expected-rejection' || key === './production-readiness-secret'
      ? 'browser-safe'
      : key.startsWith('./browser-sentry') || key === './error-reporting-preference' ? 'client' : 'server',
    // Test fakes are test-support entries, which only unit tests may import.
    skip: (key) => key.startsWith('./testing/'),
    grouping: 'file',
  },
  testSupportEntries: [
    {
      id: 'monitoring.test.browser-failure-reporter',
      entryFile: 'packages/monitoring/testing/browser-failure-reporter.ts',
      importPath: '@daoyuan/monitoring/testing/browser-failure-reporter',
    },
  ],
  allowedEdges: {
    'monitoring.failure-report': ['monitoring.failure-facts', 'monitoring.failure-limits'],
    'monitoring.failure-facts': ['monitoring.failure-limits'],
    'monitoring.failure-reference': ['monitoring.failure-facts'],
    'monitoring.failure-grouping': ['monitoring.failure-facts'],
    'monitoring.recorded-failures': ['monitoring.failure-facts'],
    'monitoring.request-failure': ['effect-kit.ports', 'monitoring.failure-facts'],
    'monitoring.client-module': ['effect-kit.ports'],
    'monitoring.browser-failure-reports': ['monitoring.browser-failure-channel', 'monitoring.failure-reference'],
    'monitoring.failure-phase': [
      'effect-kit.failure-run',
      'effect-kit.ports',
      'effect-kit.run',
      'monitoring.failure-facts',
      'monitoring.failure-limits',
      'monitoring.invocation',
      'monitoring.redaction',
      'monitoring.tracing',
    ],
    'monitoring.failure-record': [
      'monitoring.failure-facts',
      'monitoring.failure-phase',
      'monitoring.failure-reference',
      'monitoring.recorded-failures',
    ],
    'monitoring.effect': ['effect-kit.failure', 'monitoring.failure-phase', 'monitoring.tracing'],
    'monitoring.entry': ['effect-kit.ports', 'effect-kit.run', 'monitoring.invocation', 'monitoring.recorded-failures'],
    'monitoring.response-lifecycle': ['effect-kit.ports', 'effect-kit.run', 'monitoring.failure-phase'],
    'monitoring.tracing': ['effect-kit.ports', 'effect-kit.run', 'monitoring.expected-rejection', 'monitoring.failure-facts', 'monitoring.invocation', 'monitoring.redaction'],
    'monitoring.redaction': ['monitoring.failure-facts'],
    'monitoring.sentry-event': ['crypto.native', 'monitoring.redaction'],
    'monitoring.sentry-error-data': ['monitoring.failure-facts', 'monitoring.failure-limits', 'monitoring.redaction'],
    'monitoring.cloudflare-sentry': [
      'monitoring.entry',
      'monitoring.failure-limits',
      'monitoring.failure-reference',
      'monitoring.invocation',
      'monitoring.sentry-collection',
      'monitoring.sentry-error-data',
    ],
    'monitoring.browser-failure-channel': ['effect-kit.ports', 'effect-kit.run'],
    'monitoring.request-lifetime': ['effect-kit.ports', 'effect-kit.run'],
    'monitoring.invocation': ['effect-kit.ports', 'effect-kit.run'],
    'monitoring.browser-sentry': [
      'effect-kit.run',
      'monitoring.failure-facts',
      'monitoring.failure-limits',
      'monitoring.failure-reference',
      'monitoring.sentry-collection',
      'monitoring.sentry-error-data',
      'monitoring.error-reporting-preference',
      'monitoring.sentry-event',
      'monitoring.browser-failure-channel',
    ],
    'monitoring.browser-sentry-loader': ['monitoring.error-reporting-preference'],
    'monitoring.error-reporting-preference': ['schema.versioned-envelope'],
    'monitoring.production-readiness-secret': ['schema.base64'],
    'monitoring.server': ['crypto.secret', 'effect-kit.ports', 'effect-kit.run', 'monitoring.production-readiness-secret', 'schema.runtime-environment'],
  },
  entryClosures: [
    // The loader runs in every page's browser entry before hydration, so it
    // loads no Effect: it only imports the consent store and the app's
    // bootstrap when reporting may start.
    {
      entry: 'monitoring.browser-sentry-loader',
      allowedRoots: ['packages'],
      forbiddenPackages: ['effect'],
    },
  ],
  strictSourceRoots: ['packages/monitoring/src'],
} satisfies WorkspaceBoundaries;
