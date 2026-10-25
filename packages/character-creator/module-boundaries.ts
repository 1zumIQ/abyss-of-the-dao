import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: { runtimeKind: 'widget', grouping: 'package' },
  allowedEdges: {
    'character-creator': [
      'content.embed.protocol',
      'i18n.browser',
      'i18n.core',
      'shared-auth.external-auth-host',
      'domain.tavern',
      'rules.opening',
      'content.versioning',
      'ui.tokens',
      'domain.opening',
      'card-data.opening',
      'tavern-runtime',
      'schema.canonical-json',
      'schema.versioned-envelope',
    ],
  },
} satisfies WorkspaceBoundaries;
