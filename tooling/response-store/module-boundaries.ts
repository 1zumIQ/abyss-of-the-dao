import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: { runtimeKind: 'build', grouping: 'file', idPrefix: 'response-store' },
  allowedEdges: {
    'response-store.cloudflare': ['effect-kit.run', 'response-store.retention'],
    'response-store.plan': ['response-store.cloudflare', 'response-store.retention', 'cli.operation'],
  },
  strictSourceRoots: ['tooling/response-store/src'],
} satisfies WorkspaceBoundaries;
