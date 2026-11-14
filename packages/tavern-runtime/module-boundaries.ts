import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  // Scripts that need only managed host access import the host-operations
  // entry without the installation, controller or runtime code.
  packageEntries: { runtimeKind: 'widget', grouping: 'package', singleFileEntries: ['./host-operations'] },
  privateAreas: [
    // Operation scopes, deadlines, events, host-window lookups, the Tavern host
    // and Tavern Helper bridge: no installation, controller or schema code.
    {
      id: 'tavern-runtime.host-operations.kernel',
      sourceRoot: 'packages/tavern-runtime/src/host-operations',
      runtimeKind: 'widget',
    },
    // Durable host state and managed Worldbook entry codecs.
    { id: 'tavern-runtime.domain', sourceRoot: 'packages/tavern-runtime/src/domain', runtimeKind: 'widget' },
    // Plan identities, failures and resolved entries shared by every entry kind.
    {
      id: 'tavern-runtime.controller.support',
      sourceRoot: 'packages/tavern-runtime/src/controller/support.ts',
      runtimeKind: 'widget',
    },
    // Per-kind plan materialization and Ledger inventory entries.
    { id: 'tavern-runtime.controller.kinds', sourceRoot: 'packages/tavern-runtime/src/controller/kinds', runtimeKind: 'widget' },
  ],
  allowedEdges: {
    'tavern-runtime': [
      'tavern-runtime.host-operations.kernel',
      'tavern-runtime.controller.kinds',
      'tavern-runtime.controller.support',
      'tavern-runtime.domain',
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
      'crypto.sha256',
      'domain.entry-content.facts',
      'domain.entry-index',
      'domain.tavern',
      'rules.transport',
      'monitoring.failure-limits',
      'monitoring.sentry',
      'monitoring.sentry-error-data',
      'modal.embed.protocol',
      'rules.tavern-apply',
      'content.images',
      'card-data.character-pools',
    ],
    'tavern-runtime.controller.kinds': [
      'content.images',
      'domain.entry-content.facts',
      'domain.tavern',
      'rules.tavern-apply',
      'rules.tavern-projection',
      'rules.transport',
      'tavern-runtime.controller.support',
      'tavern-runtime.domain',
    ],
    'tavern-runtime.controller.support': ['crypto.sha256', 'domain.tavern', 'tavern-runtime.domain'],
    'tavern-runtime.domain': ['content.workshop-identity', 'domain.entry-content', 'domain.tavern'],
    'tavern-runtime.host-operations': ['tavern-runtime.host-operations.kernel'],
    'tavern-runtime.host-operations.kernel': ['domain.tavern', 'monitoring.failure-limits'],
  },
  entryClosures: [
    // Scripts loading the host-operations entry load only the kernel and the
    // reported-failure limits: no installation, controller or domain code, and
    // no schema runtime.
    {
      entry: 'tavern-runtime.host-operations',
      allowedRoots: ['packages/tavern-runtime/src/host-operations', 'packages/monitoring/src/failure-limits.ts'],
      forbiddenPackages: ['zod'],
    },
  ],
  entryFamilies: {
    'ui-entry-family': ['tavern-runtime'],
    'schema-entry-family': ['tavern-runtime', 'tavern-runtime.controller.support', 'tavern-runtime.domain'],
    'entry-kind-behavior': ['tavern-runtime.controller.kinds'],
  },
} satisfies WorkspaceBoundaries;
