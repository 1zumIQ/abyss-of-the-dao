import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: { runtimeKind: 'build', grouping: 'file' },
  allowedEdges: {
    'workers-builds.artifact': ['effect-kit.ports', 'effect-kit.run'],
    'workers-builds.environment': ['effect-kit.ports'],
    'workers-builds.worker-classes': ['workers-builds.wrangler-source'],
    'workers-builds.wrangler-output': ['effect-kit.ports', 'effect-kit.run'],
  },
  strictSourceRoots: ['tooling/workers-builds/src'],
} satisfies WorkspaceBoundaries;
