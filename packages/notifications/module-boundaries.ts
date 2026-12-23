import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    // Notification center and management views are client code; the
    // management HTTP adapter and the Worker backend run on the server.
    runtimeKind: (key) => key.startsWith('./ui/') || key === './administration/ui' ? 'client'
      : key === './administration/server' || key === './worker' ? 'server'
        : 'browser-safe',
    // The notification owner render helper is test support, which only tests may import.
    skip: (key) => key.startsWith('./testing/'),
    grouping: 'directory',
    // Management and the server backend have their own areas, so the
    // contracts directory does not absorb them.
    areaRoots: [
      'packages/notifications/src/administration/server',
      'packages/notifications/src/administration/ui',
      'packages/notifications/src/worker',
    ],
  },
  testSupportEntries: [
    {
      id: 'notifications.test.notification-owner',
      entryFile: 'packages/notifications/testing/notification-owner.tsx',
      importPath: '@daoyuan/notifications/testing/notification-owner',
    },
  ],
  allowedEdges: {
    'notifications.administration-server': ['effect-kit.failure', 'effect-kit.ports', 'effect-kit.run', 'monitoring.failure-facts', 'notifications.contracts', 'http.request-body'],
    'notifications.administration-ui': [
      'effect-kit.ports',
      'effect-kit.react',
      'effect-kit.run',
      'i18n.core',
      'i18n.react',
      'monitoring.failure-facts',
      'monitoring.failure-reference',
      'monitoring.request-failure',
      'monitoring.request-lifetime',
      'notifications.contracts',
      'ui.badge',
      'ui.button',
      'ui.clipboard',
      'ui.dialog',
      'ui.dropdown-menu',
      'ui.identity-tone',
      'ui.list-controls',
      'schema.text',
      'ui.code-point-limit',
      'ui.input',
      'ui.markdown',
      'ui.markdown-view-tabs',
      'ui.mobile-shell',
      'ui.native-select',
      'ui.notice',
      'ui.text-code-editor-markdown',
      'ui.textarea',
    ],
    'notifications.contracts': ['schema.text', 'schema.versioned-envelope'],
    'notifications.ui-notification-center': [
      'effect-kit.dom',
      'effect-kit.failure',
      'effect-kit.ports',
      'effect-kit.react',
      'effect-kit.run',
      'monitoring.failure-facts',
      'monitoring.failure-reference',
      'monitoring.failure-report',
      'monitoring.request-failure',
      'notifications.contracts',
      'i18n.core',
      'i18n.react',
      'ui.button',
      'ui.cn',
      'ui.diagnostics',
      'ui.diagnostics-upload',
      'ui.dialog',
      'ui.drawer',
      'ui.image-lightbox',
      'ui.loading-icon',
      'ui.markdown',
      'ui.mobile-shell',
      'ui.toast',
    ],
    'notifications.worker': [
      'effect-kit.ports',
      'effect-kit.run',
      'monitoring.effect',
      'monitoring.failure-record',
      'monitoring.failure-reference',
      'notifications.contracts',
      'schema.canonical-json',
      'schema.versioned-envelope',
      'shared-auth.session-config',
      'shared-auth.session-server',
    ],
  },
  strictSourceRoots: ['packages/notifications/src'],
} satisfies WorkspaceBoundaries;
