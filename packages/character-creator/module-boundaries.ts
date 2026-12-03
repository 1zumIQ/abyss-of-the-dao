import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: { runtimeKind: 'widget', grouping: 'package' },
  allowedEdges: {
    'character-creator': [
      'embed.host',
      'embed.protocol',
      'i18n.browser',
      'i18n.core',
      'shared-auth.external-auth-host',
      'domain.tavern',
      'monitoring.failure-limits',
      'rules.opening',
      'content.versioning',
      'content.workshop-identity',
      'ui.clipboard',
      'ui.tokens',
      'ui.segmented-styles',
      'domain.opening',
      'card-data.opening',
      'card-data.opening-contracts',
      'content.images',
      'tavern-runtime.host-operations',
      'schema.canonical-json',
      'schema.versioned-envelope',
    ],
  },
} satisfies WorkspaceBoundaries;
