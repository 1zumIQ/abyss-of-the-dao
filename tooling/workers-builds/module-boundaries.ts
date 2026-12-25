import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: { runtimeKind: 'build', grouping: 'file' },
  privateAreas: [{
    // Imports of the plain JavaScript guard resolve to its declaration.
    id: 'workers-builds.node-runtime.declaration',
    sourceRoot: 'tooling/workers-builds/src/node-runtime.d.mts',
    runtimeKind: 'build',
  }],
  allowedEdges: {
    'workers-builds.artifact': ['effect-kit.ports', 'effect-kit.run'],
    'workers-builds.environment': ['effect-kit.ports'],
    'workers-builds.route-worker': [
      'cli.command',
      'cli.failure',
      'cli.target',
      'effect-kit.ports',
      'effect-kit.run',
      'workers-builds.environment',
      'workers-builds.node-runtime.declaration',
      'workers-builds.wrangler-source',
    ],
    'workers-builds.worker-classes': ['workers-builds.wrangler-source'],
    'workers-builds.wrangler-output': ['effect-kit.ports', 'effect-kit.run'],
  },
  strictSourceRoots: ['tooling/workers-builds/src'],
} satisfies WorkspaceBoundaries;
