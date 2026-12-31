import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: { runtimeKind: 'browser-safe', grouping: 'file' },
  strictSourceRoots: ['packages/rule-engine/src'],
} satisfies WorkspaceBoundaries;
