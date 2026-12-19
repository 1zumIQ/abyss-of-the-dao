import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

/**
 * The CLI has no public entry: Apps declare themselves against
 * `@daoyuan/app-manifest`, and the kernel loads their declarations by path,
 * so no App appears here.
 */
export default {
  privateAreas: [
    { id: 'ops-cli.main', sourceRoot: 'tooling/daoyuan-ops-cli/src/main.ts', runtimeKind: 'build' },
    { id: 'ops-cli.kernel', sourceRoot: 'tooling/daoyuan-ops-cli/src/kernel', runtimeKind: 'build' },
    { id: 'ops-cli.domains', sourceRoot: 'tooling/daoyuan-ops-cli/src/domains', runtimeKind: 'build' },
  ],
  allowedEdges: {
    'ops-cli.domains': [
      'domain.entry-patch',
      'app-manifest.provisions',
      'card-data.character-pool-dlc',
      'ops-cli.kernel',
      'cli.command',
      'cli.credentials',
      'cli.operation',
      'cli.operator',
      'cli.sentry',
      'cli.target',
      'cloudflare-waf.sync',
      'content.wiki-dataset',
      'content.workshop-identity',
      'domain.dymod',
      'domain.assets',
      'domain.content-diff',
      'domain.entry-content',
      'domain.entry-content.facts',
      'domain.entry-content.resource',
      'domain.mod-content',
      'domain.registry',
      'domain.registry-limits',
      'effect-kit.ports',
      'response-store.cloudflare',
      'response-store.plan',
      'response-store.retention',
      'rules.transport',
      'rules.findings',
      'schema.canonical-json',
      'schema.versioned-envelope',
      'workers-builds.artifact',
    ],
    'ops-cli.kernel': [
      'app-manifest.declaration',
      'app-manifest.provisions',
      'cli.failure',
      'cli.operation',
      'cli.operation-testing',
      'effect-kit.dom',
      'effect-kit.ports',
      'effect-kit.run',
      'effect-kit.testing',
    ],
    'ops-cli.main': ['ops-cli.domains', 'ops-cli.kernel', 'cli.failure', 'effect-kit.run'],
  },
  strictSourceRoots: ['tooling/daoyuan-ops-cli/src'],
} satisfies WorkspaceBoundaries;
