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
      'domain.wiki-package-publication',
      'content.terms.domain',
      'content.terms.index',
      'term-popover.element',
      'content.wiki-dataset',
      'content.workshop-identity',
      'embed.protocol',
      'monitoring.failure-limits',
      'tavern-runtime.host-operations',
      'effect-kit.timer-port',
    ],
  },
  entryClosures: [
    // The loaders and the runtime are CDN scripts that load no Effect: their
    // timers are TimerPorts over the page windows. The package's entries are
    // one area, so this closure covers every export.
    {
      entry: 'terms-widget',
      allowedRoots: ['packages'],
      forbiddenPackages: ['effect'],
    },
  ],
  entryFamilies: {
    'ui-entry-family': ['terms-widget'],
    'schema-entry-family': ['terms-widget'],
  },
} satisfies WorkspaceBoundaries;
