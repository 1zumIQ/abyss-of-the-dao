import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  privateAreas: [
    { id: 'response-store.cloudflare', sourceRoot: 'tooling/response-store/src/cloudflare.ts', runtimeKind: 'build' },
    { id: 'response-store.retention', sourceRoot: 'tooling/response-store/src/retention.ts', runtimeKind: 'build' },
    { id: 'response-store.ops', sourceRoot: 'tooling/response-store/src/ops', runtimeKind: 'build' },
  ],
  allowedEdges: {
    'response-store.ops': [
      'response-store.cloudflare',
      'response-store.retention',
      'ops-cli.contracts.storage',
      'cli.operation',
      'cli.target',
    ],
    'response-store.cloudflare': ['response-store.retention'],
  },
  strictSourceRoots: ['tooling/response-store/src'],
} satisfies WorkspaceBoundaries;
