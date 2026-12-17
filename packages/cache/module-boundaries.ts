import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    runtimeKind: (key) => key === './response-store-retention' || key === './cloudflare' || key === './stats-response' ? 'server' : 'browser-safe',
    grouping: 'file',
  },
  allowedEdges: {
    'cache.response-store-source': ['cache.response-store-policy', 'effect-kit.ports'],
    'cache.response-store-retention': ['cache.response-store-policy', 'cache.response-store-source', 'effect-kit.ports', 'effect-kit.run'],
    'cache.stats-response': ['cache.if-none-match'],
    'cache.cloudflare': ['cache.contracts', 'effect-kit.ports', 'effect-kit.run'],
  },
  srcTopLevelRoots: ['packages/cache/src'],
  strictSourceRoots: ['packages/cache/src'],
} satisfies WorkspaceBoundaries;
