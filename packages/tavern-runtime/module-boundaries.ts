import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  // Scripts that need only managed host access import the host-operations
  // entry without the installation, controller or runtime code.
  testSupportEntries: [{
    id: 'tavern-runtime.test.install-input',
    entryFile: 'packages/tavern-runtime/testing/install-input.ts',
    importPath: '@daoyuan/tavern-runtime/testing/install-input',
  }],
  packageEntries: { skip: key => key.startsWith('./testing/'), runtimeKind: 'widget', grouping: 'package', singleFileEntries: ['./host-operations'] },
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
      'domain.dymod',
      'card-data.character-pool-dlc',
      'content.workshop-identity',
      'card-data.bundles',
      // Whether installed injection filters the directories, with its chat guidance.
      'card-data.directory-injection',
      'card-data.directory-injection-contract',
      'card-data.directory-injection-messages',
      'effect-kit.defect',
      'effect-kit.dom',
      'effect-kit.failure-run',
      'effect-kit.lifetime',
      'effect-kit.run',
      'effect-kit.timer-port',
      'effect-kit.timer-runner',
      'effect-kit.timers',
      'tavern-runtime.host-operations.kernel',
      'tavern-runtime.controller.kinds',
      'tavern-runtime.controller.support',
      'tavern-runtime.domain',
      'i18n.browser',
      'i18n.core',
      'shared-auth.external-auth-host',
      'embed.host',
      'crypto.sha256',
      'domain.entry-content.facts',
      'domain.entry-content',
      'domain.entry-index',
      'domain.tavern',
      'rules.transport',
      'monitoring.failure-facts',
      'monitoring.failure-limits',
      'monitoring.failure-reference',
      'monitoring.failure-report',
      'monitoring.sentry',
      'monitoring.sentry-event',
      'monitoring.sentry-collection',
      'monitoring.sentry-error-data',
      'embed.protocol',
      'rules.tavern-apply',
      'content.images',
      'card-data.character-pools',
      // In-place replacement: the registered card's built-in originals, the
      // shared patch merge and the inverse Tavern projections.
      'card-data.card-originals',
      'content.versioning',
      'domain.card-manifest',
      'rules.entry',
      'domain.entry-patch',
    ],
    'tavern-runtime.controller.kinds': [
      'card-data.card-originals',
      'schema.canonical-json',
      'domain.card-manifest',
      'domain.entry-patch',
      'crypto.sha256',
      'content.images',
      'domain.entry-content.facts',
      'domain.tavern',
      'rules.tavern-apply',
      'rules.tavern-projection',
      'rules.transport',
      'tavern-runtime.controller.support',
      'tavern-runtime.domain',
    ],
    'tavern-runtime.controller.support': ['domain.entry-content', 'content.workshop-identity', 'crypto.sha256', 'domain.tavern', 'tavern-runtime.domain'],
    'tavern-runtime.domain': ['content.workshop-identity', 'domain.entry-content', 'domain.tavern'],
    'tavern-runtime.host-operations': ['tavern-runtime.host-operations.kernel'],
    'tavern-runtime.host-operations.kernel': ['domain.tavern', 'effect-kit.timer-port', 'monitoring.failure-facts', 'monitoring.failure-grouping', 'schema.origin'],
  },
  entryClosures: [
    // Scripts loading the host-operations entry load only the kernel, its
    // timer seam and the shared failure facts and grouping: no installation, controller
    // or domain code, no schema runtime and no Effect runtime.
    {
      entry: 'tavern-runtime.host-operations',
      allowedRoots: [
        'packages/tavern-runtime/src/host-operations',
        'packages/effect-kit/src/timer-port.ts',
        'packages/monitoring/src/failure-facts.ts',
        'packages/monitoring/src/failure-grouping.ts',
        'packages/monitoring/src/failure-limits.ts',
        // Imports nothing: the loopback host rule.
        'packages/schema/src/origin.ts',
      ],
      forbiddenPackages: ['effect', 'zod'],
    },
    // The Scripts bootstrap is the loader every Tavern page runs before it
    // knows whether Workshop is wanted: it loads the controller module on
    // demand and stays Effect-free (about 18 kB gzip it would otherwise add;
    // apps/scripts' build test checks the bundle reads no Effect module). The
    // controller code it hands off to owns its work with Effect.
    {
      entry: 'tavern-runtime',
      importPaths: ['@daoyuan/tavern-runtime/entrypoint'],
      allowedRoots: [
        'packages/tavern-runtime/src/entrypoint/index.ts',
        'packages/tavern-runtime/src/entrypoint/bootstrap.ts',
        'packages/tavern-runtime/src/entrypoint/bootstrap-error.ts',
        'packages/tavern-runtime/src/entrypoint/bootstrap-notice.ts',
        'packages/tavern-runtime/src/entrypoint/character-refresh.ts',
        'packages/tavern-runtime/src/entrypoint/open-button-event.ts',
        'packages/tavern-runtime/src/host-operations',
        'packages/tavern-runtime/src/messages.ts',
        'packages/tavern-runtime/src/runtime/browser-requirements.ts',
        'packages/tavern-runtime/src/runtime/console-diagnostics.ts',
        'packages/tavern-runtime/src/runtime/contracts.ts',
        'packages/tavern-runtime/src/runtime/daoyuan-workshop-sentry.ts',
        'packages/tavern-runtime/src/runtime/entry-index-state.ts',
        'packages/tavern-runtime/src/runtime/host-lifecycle.ts',
        'packages/tavern-runtime/src/runtime/host-workload.ts',
        'packages/tavern-runtime/src/runtime/sentry-reporter.ts',
        'packages/crypto',
        // Import nothing: the entry-index event name and the identifier bound.
        // Their contract modules would add about 13 kB gzip.
        'packages/domain/src/entry-index/state-event.ts',
        'packages/domain/src/tavern/read-limits.ts',
        'packages/effect-kit/src/failure-run.ts',
        'packages/effect-kit/src/timer-port.ts',
        'packages/embed',
        'packages/i18n',
        'packages/monitoring',
        'packages/schema',
      ],
      forbiddenPackages: ['effect'],
    },
  ],
  entryFamilies: {
    'schema-entry-family': ['tavern-runtime', 'tavern-runtime.controller.support', 'tavern-runtime.domain'],
    'entry-kind-behavior': ['tavern-runtime.controller.kinds'],
    // The owner host writes a Worldbook entry's card position.
    'entry-kind-host-abi': ['tavern-runtime'],
  },
} satisfies WorkspaceBoundaries;
