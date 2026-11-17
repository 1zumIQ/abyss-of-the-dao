import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: { runtimeKind: 'build', grouping: 'file' },
  allowedEdges: {
    'workers-builds.worker-classes': ['workers-builds.wrangler-source'],
  },
  strictSourceRoots: ['tooling/workers-builds/src'],
} satisfies WorkspaceBoundaries;
