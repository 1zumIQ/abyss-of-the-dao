import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  entries: [
    { id: 'check-ip.badge.server', entryFile: 'apps/check-ip/src/modules/ip-badge/server/index.ts', runtimeKind: 'server' },
  ],
  allowedEdges: {
    'check-ip.badge.server': ['monitoring.failure-phase'],
  },
  srcTopLevelRoots: ['apps/check-ip/src/app', 'apps/check-ip/src/modules'],
  strictSourceRoots: ['apps/check-ip/src/modules'],
} satisfies WorkspaceBoundaries;
