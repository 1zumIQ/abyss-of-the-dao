import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    runtimeKind: (key) => key === './sentry' || key === './sentry-error-data' || key === './redaction'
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
    'monitoring.failure-report': ['monitoring.failure-limits'],
    'monitoring.failure-phase': ['monitoring.failure-limits', 'monitoring.invocation', 'monitoring.redaction', 'monitoring.tracing'],
    'monitoring.response-lifecycle': ['monitoring.failure-phase'],
    'monitoring.tracing': ['monitoring.expected-rejection', 'monitoring.invocation', 'monitoring.redaction'],
    'monitoring.sentry': ['crypto.native', 'monitoring.redaction'],
    'monitoring.sentry-error-data': ['monitoring.failure-limits', 'monitoring.redaction'],
    'monitoring.cloudflare-sentry': [
      'monitoring.failure-limits',
      'monitoring.failure-reference',
      'monitoring.invocation',
      'monitoring.sentry-error-data',
    ],
    'monitoring.browser-sentry': [
      'monitoring.failure-limits',
      'monitoring.failure-reference',
      'monitoring.sentry-error-data',
      'monitoring.error-reporting-preference',
      'monitoring.sentry',
      'monitoring.browser-failure-channel',
    ],
    'monitoring.browser-sentry-loader': ['monitoring.error-reporting-preference'],
    'monitoring.error-reporting-preference': ['schema.versioned-envelope'],
    'monitoring.production-readiness-secret': ['schema.base64'],
    'monitoring.server': ['crypto.secret', 'monitoring.production-readiness-secret', 'schema.runtime-environment'],
  },
  srcTopLevelRoots: ['packages/monitoring/src'],
  strictSourceRoots: ['packages/monitoring/src'],
} satisfies WorkspaceBoundaries;
