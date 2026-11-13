import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

/**
 * The CLI's one public entry is the declaration SDK Apps import. The kernel
 * loads App declarations by path, so no App appears here.
 */
export default {
  packageEntries: {
    runtimeKind: 'build',
    grouping: 'file',
    toId: () => 'ops-cli.app',
  },
  privateAreas: [
    { id: 'ops-cli.main', sourceRoot: 'tooling/daoyuan-ops-cli/src/main.ts', runtimeKind: 'build' },
    { id: 'ops-cli.kernel', sourceRoot: 'tooling/daoyuan-ops-cli/src/kernel', runtimeKind: 'build' },
    { id: 'ops-cli.domains', sourceRoot: 'tooling/daoyuan-ops-cli/src/domains', runtimeKind: 'build' },
  ],
  allowedEdges: {
    'ops-cli.app': ['cli.target', 'cloudflare-waf.sync', 'workers-builds.wrangler-source'],
    'ops-cli.domains': [
      'ops-cli.app',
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
      'domain.mod-content',
      'domain.registry',
      'response-store.cloudflare',
      'response-store.plan',
      'response-store.retention',
      'rules.transport',
      'rules.findings',
      'schema.canonical-json',
      'workers-builds.artifact',
    ],
    'ops-cli.kernel': ['ops-cli.app', 'cli.failure', 'cli.operation', 'cli.operation-testing'],
    'ops-cli.main': ['ops-cli.domains', 'ops-cli.kernel', 'cli.failure'],
  },
  strictSourceRoots: ['tooling/daoyuan-ops-cli/src'],
} satisfies WorkspaceBoundaries;
