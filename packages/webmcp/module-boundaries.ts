import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  allowedEdges: {
    'webmcp.registration': ['effect-kit.ports', 'effect-kit.run'],
  },
  packageEntries: { runtimeKind: 'browser-safe', grouping: 'file' },
  srcTopLevelRoots: ['packages/webmcp/src'],
  strictSourceRoots: ['packages/webmcp/src'],
} satisfies WorkspaceBoundaries;
