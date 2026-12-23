import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: { runtimeKind: 'build', grouping: 'file', idPrefix: 'response-store' },
  allowedEdges: {
    'response-store.cloudflare': ['cache.response-store-source', 'cli.cloudflare-api', 'cli.target', 'workers-builds.wrangler-source', 'effect-kit.ports', 'effect-kit.run', 'response-store.retention'],
    'response-store.plan': ['cache.response-store-policy', 'cli.target', 'response-store.cloudflare', 'response-store.retention', 'cli.operation', 'effect-kit.ports'],
    'response-store.retention': ['cache.response-store-source', 'effect-kit.failure', 'effect-kit.ports', 'cache.response-store-policy'],
  },
  strictSourceRoots: ['tooling/response-store/src'],
} satisfies WorkspaceBoundaries;
