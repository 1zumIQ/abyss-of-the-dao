import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    runtimeKind: (key) => key.startsWith('./ui/') ? 'client' : 'browser-safe',
    grouping: 'directory',
  },
  allowedEdges: {
    'notifications.contracts': ['schema.text', 'schema.versioned-envelope'],
    'notifications.ui-notification-center': [
      'notifications.contracts',
      'i18n.core',
      'i18n.react',
      'ui.button',
      'ui.cn',
      'ui.diagnostics',
      'ui.dialog',
      'ui.drawer',
      'ui.markdown',
      'ui.mobile-shell',
      'ui.toast',
    ],
  },
  srcTopLevelRoots: ['packages/notifications/src'],
  strictSourceRoots: ['packages/notifications/src'],
} satisfies WorkspaceBoundaries;
