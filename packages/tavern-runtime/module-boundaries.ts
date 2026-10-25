import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: { runtimeKind: 'widget', grouping: 'package' },
  allowedEdges: {
    'tavern-runtime': [
      'content.character.registry',
      'i18n.browser',
      'i18n.core',
      'shared-auth.external-auth-host',
      'ui.embed-capabilities',
      'ui.embed-frame-copy',
      'ui.embed-frame-diagnostics',
      'ui.embed-iframe-permissions',
      'ui.embed-parent-window',
      'ui.embed-window-module',
      'domain.crypto',
      'domain.entry-index',
      'domain.tavern',
      'rules.tavern-projection',
      'rules.transport',
      'monitoring.sentry',
      'monitoring.sentry-error-data',
      'content.embed.protocol',
      'rules.tavern-apply',
      'content.images',
      'card-data.character-pools',
    ],
  },
  entryFamilies: {
    'ui-entry-family': ['tavern-runtime'],
    'schema-entry-family': ['tavern-runtime'],
  },
} satisfies WorkspaceBoundaries;
