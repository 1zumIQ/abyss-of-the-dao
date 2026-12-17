import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: { runtimeKind: 'build', grouping: 'file', idPrefix: 'response-store' },
  privateAreas: [
    { id: 'response-store.policy', sourceRoot: 'tooling/response-store/src/policy.ts', runtimeKind: 'build' },
  ],
  allowedEdges: {
    'response-store.cloudflare': ['cache.response-store-source', 'effect-kit.ports', 'effect-kit.run', 'response-store.retention'],
    'response-store.plan': ['response-store.cloudflare', 'response-store.retention', 'cli.operation', 'effect-kit.ports'],
    'response-store.retention': ['cache.response-store-source', 'effect-kit.ports', 'cache.response-store-policy'],
  },
  strictSourceRoots: ['tooling/response-store/src'],
} satisfies WorkspaceBoundaries;
