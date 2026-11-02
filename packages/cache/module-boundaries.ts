import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    runtimeKind: (key) => key === './cloudflare' ? 'server' : 'browser-safe',
    grouping: 'file',
  },
  allowedEdges: {
    'cache.cloudflare': ['cache.contracts'],
  },
  srcTopLevelRoots: ['packages/cache/src'],
  strictSourceRoots: ['packages/cache/src'],
} satisfies WorkspaceBoundaries;
