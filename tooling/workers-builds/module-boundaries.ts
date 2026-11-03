import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: { runtimeKind: 'build', grouping: 'file' },
  strictSourceRoots: ['tooling/workers-builds/src'],
} satisfies WorkspaceBoundaries;
