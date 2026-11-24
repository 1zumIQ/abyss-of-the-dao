import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: { runtimeKind: 'widget', grouping: 'package' },
  allowedEdges: {
    'terms-widget': [
      'i18n.browser',
      'i18n.core',
      'shared-auth.external-auth-host',
      'ui.clipboard',
      'embed.host',
      'domain.entry-content.facts',
      'domain.entry-index',
      'content.terms.domain',
      'content.terms.index',
      'term-popover.element',
      'content.wiki-dataset',
      'content.workshop-identity',
      'embed.protocol',
      'monitoring.failure-limits',
      'tavern-runtime.host-operations',
    ],
  },
  entryFamilies: {
    'ui-entry-family': ['terms-widget'],
    'schema-entry-family': ['terms-widget'],
  },
} satisfies WorkspaceBoundaries;
