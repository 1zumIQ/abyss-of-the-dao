import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: { runtimeKind: 'build', grouping: 'file' },
  allowedEdges: {
    'cli.credentials': ['cli.operation', 'cli.target'],
    'cli.operation-testing': ['cli.operation'],
    'cli.operator': ['cli.credentials', 'cli.operation', 'cli.target'],
    'cli.failure': ['monitoring.failure-limits', 'monitoring.redaction'],
    'cli.target': ['cli.operation'],
  },
  srcTopLevelRoots: ['tooling/cli/src'],
  strictSourceRoots: ['tooling/cli/src'],
} satisfies WorkspaceBoundaries;
