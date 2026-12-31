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
      'monitoring.failure-report',
      'rules.opening',
      'content.versioning',
      'content.workshop-identity',
      'schema.text',
      'ui.code-point-limit',
      'ui.clipboard',
      'ui.tokens',
      'ui.segmented-styles',
      'domain.opening',
      'card-data.opening',
      'card-data.opening-contracts',
      'content.images',
      'tavern-runtime.host-operations',
      'schema.canonical-json',
      'schema.origin',
      'schema.versioned-envelope',
      'effect-kit.timer-port',
    ],
  },
  entryClosures: [
    // The creator ships as one IIFE inlined into every installed card, so it
    // loads no Effect: its timers are TimerPorts. Its source graph is already
    // held by allowedEdges; this closure keeps the effect package out by check.
    {
      entry: 'character-creator',
      allowedRoots: ['packages'],
      forbiddenPackages: ['effect'],
    },
  ],
} satisfies WorkspaceBoundaries;
