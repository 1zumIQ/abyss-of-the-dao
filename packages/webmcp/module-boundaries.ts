import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: { runtimeKind: 'browser-safe', grouping: 'file' },
  srcTopLevelRoots: ['packages/webmcp/src'],
  strictSourceRoots: ['packages/webmcp/src'],
} satisfies WorkspaceBoundaries;
