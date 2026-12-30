import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    // The data plane, shell and access gate are client code; route builders,
    // browser helpers, response rules and static intros are browser-safe; JSON response
    // encoding runs on the server.
    runtimeKind: (key, target) => key === './data' || key === './access-gate' || target.includes('/src/shell/') ? 'client'
      : key.startsWith('./server/') ? 'server'
        : 'browser-safe',
    toId: 'capability-directory',
    // The shell's message catalog is test support, which only unit tests may import.
    skip: (key) => key.startsWith('./testing/'),
    grouping: 'directory',
  },
  testSupportEntries: [
    {
      id: 'workshop-client.test.messages',
      entryFile: 'packages/workshop-client/testing/messages.ts',
      importPath: '@daoyuan/workshop-client/testing/messages',
    },
  ],
  entryFamilyTargets: {
    // Feature views link to public Workshop pages through the typed route builder.
    'workshop-public-navigation': ['workshop-client.navigation'],
  },
  allowedEdges: {
    'workshop-client.shell': [
      'effect-kit.ports',
      'effect-kit.react',
      'effect-kit.run',
      'i18n.core',
      'i18n.react',
      'shared-auth.browser',
      'shared-auth.contracts',
      'ui.account-settings-dialog',
      'ui.badge',
      'ui.button',
      'ui.cn',
      'ui.diagnostics',
      'ui.diagnostics-upload',
      'ui.diagnostics-upload-availability',
      'ui.dialog',
      'ui.document-link',
      'ui.error-reporting-settings',
      'ui.in-page-anchor',
      'ui.intent-prefetch-link',
      'ui.legal-consent',
      'ui.loading-icon',
      'ui.mobile-shell',
      'ui.page-link',
      'ui.refresh-action-button',
      'ui.return-navigation',
      'ui.route-error',
      'ui.side-drawer',
      'ui.sidebar-state',
      'ui.theme',
      'ui.toast',
      'ui.topbar',
      'ui.use-hydrated',
      'workshop-client.browser',
      'workshop-client.data',
      'workshop-client.static-ui',
      'workshop-observability.failure',
      'monitoring.client-module',
      'monitoring.failure-facts',
      'monitoring.request-failure',
    ],
    'workshop-client.access-gate': ['i18n.core', 'i18n.react', 'shared-auth.browser', 'ui.button', 'ui.document-link', 'ui.state-panel', 'workshop-client.shell'],
    'workshop-client.browser': ['embed.host'],
    'workshop-client.data': [
      'effect-kit.ports',
      'effect-kit.react',
      'effect-kit.run',
      'effect-kit.timers',
      'monitoring.failure-facts',
      'monitoring.failure-reference',
      'monitoring.request-failure',
      'monitoring.request-lifetime',
      'workshop-observability.failure',
    ],
    'workshop-client.server.browser-json': ['monitoring.failure-phase'],
  },
  strictSourceRoots: ['packages/workshop-client/src'],
} satisfies WorkspaceBoundaries;
