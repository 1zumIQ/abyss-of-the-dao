import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: { runtimeKind: 'server', grouping: 'file' },
  allowedEdges: {
    'ip-badge.server': ['i18n.core', 'monitoring.failure-record', 'monitoring.failure-reference'],
  },
  strictSourceRoots: ['packages/ip-badge/src'],
} satisfies WorkspaceBoundaries;
