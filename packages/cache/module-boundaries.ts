import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    runtimeKind: (key) => key === './cloudflare' ? 'server' : 'browser-safe',
    grouping: 'file',
  },
  allowedEdges: {
    'cache.cloudflare': ['cache.contracts', 'effect-kit.ports', 'effect-kit.run'],
  },
  srcTopLevelRoots: ['packages/cache/src'],
  strictSourceRoots: ['packages/cache/src'],
} satisfies WorkspaceBoundaries;
