import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  allowedEdges: {
    'webmcp.registration': ['effect-kit.ports', 'effect-kit.run'],
    'webmcp.tool': ['effect-kit.ports', 'effect-kit.run', 'webmcp.registration'],
  },
  packageEntries: { runtimeKind: 'browser-safe', grouping: 'file', skip: (key) => key.startsWith('./testing/') },
  strictSourceRoots: ['packages/webmcp/src'],
} satisfies WorkspaceBoundaries;
