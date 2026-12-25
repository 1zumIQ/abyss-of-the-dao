import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  allowedEdges: {
    'webmcp.registration': ['effect-kit.ports', 'effect-kit.run', 'webmcp.model-context'],
  },
  packageEntries: { runtimeKind: 'browser-safe', grouping: 'file' },
  strictSourceRoots: ['packages/webmcp/src'],
} satisfies WorkspaceBoundaries;
