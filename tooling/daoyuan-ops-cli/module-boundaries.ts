import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

/** Domains whose contracts owners import to implement their operations. */
const ownedContracts = ['assets', 'creator', 'db', 'deploy', 'scripts', 'sentry', 'storage', 'verify', 'waf'] as const;

export default {
  packageEntries: {
    runtimeKind: 'build',
    grouping: 'file',
    toId: (key) => `ops-cli.contracts.${key.slice('./contracts/'.length)}`,
  },
  privateAreas: [
    { id: 'ops-cli.main', sourceRoot: 'tooling/daoyuan-ops-cli/src/main.ts', runtimeKind: 'build' },
    { id: 'ops-cli.kernel', sourceRoot: 'tooling/daoyuan-ops-cli/src/kernel', runtimeKind: 'build' },
    { id: 'ops-cli.domains', sourceRoot: 'tooling/daoyuan-ops-cli/src/domains', runtimeKind: 'build' },
    { id: 'ops-cli.owners', sourceRoot: 'tooling/daoyuan-ops-cli/src/domains/owners.ts', runtimeKind: 'build' },
  ],
  allowedEdges: {
    ...Object.fromEntries(ownedContracts.map((domain) => [
      `ops-cli.contracts.${domain}`,
      // Image assets share one bucket across environments, so they take no target.
      domain === 'assets' ? ['ops-cli.owners', 'cli.operation'] : ['ops-cli.owners', 'cli.operation', 'cli.target'],
    ])),
    'ops-cli.owners': ['cli.operation'],
    'ops-cli.domains': [
      'ops-cli.kernel',
      'ops-cli.owners',
      ...ownedContracts.map((domain) => `ops-cli.contracts.${domain}`),
      'cli.command',
      'cli.credentials',
      'cli.operation',
      'cli.sentry',
      'cli.target',
    ],
    'ops-cli.kernel': ['cli.failure', 'cli.operation'],
    'ops-cli.main': ['ops-cli.domains', 'ops-cli.kernel', 'cli.failure'],
  },
  strictSourceRoots: ['tooling/daoyuan-ops-cli/src'],
} satisfies WorkspaceBoundaries;
