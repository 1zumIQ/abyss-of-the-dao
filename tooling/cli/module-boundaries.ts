import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: { runtimeKind: 'build', grouping: 'file' },
  privateAreas: [
    { id: 'cli.sentry-lookup', sourceRoot: 'tooling/cli/src/sentry-lookup.ts', runtimeKind: 'build' },
  ],
  allowedEdges: {
    'cli.artifact-writer': ['cli.operation', 'effect-kit.ports'],
    'cli.cloudflare-api': ['cli.failure', 'effect-kit.ports'],
    'cli.command': ['effect-kit.ports'],
    'cli.credentials': ['cli.operation', 'cli.target', 'effect-kit.ports'],
    'cli.operation-testing': ['cli.artifact-writer', 'cli.operation', 'effect-kit.ports', 'effect-kit.run'],
    'cli.operator': ['cli.credentials', 'cli.failure', 'cli.operation', 'cli.target', 'effect-kit.ports', 'effect-kit.run'],
    'cli.failure': ['effect-kit.failure-run', 'monitoring.failure-limits', 'monitoring.failure-reference', 'monitoring.redaction'],
    'cli.sentry': ['cli.command', 'cli.target', 'effect-kit.ports'],
    'cli.target': ['cli.failure', 'cli.operation', 'effect-kit.ports', 'schema.origin'],
  },
  strictSourceRoots: ['tooling/cli/src'],
} satisfies WorkspaceBoundaries;
