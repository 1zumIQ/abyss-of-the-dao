import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: { runtimeKind: 'browser-safe', grouping: 'file' },
  srcTopLevelRoots: ['packages/rule-engine/src'],
  strictSourceRoots: ['packages/rule-engine/src'],
} satisfies WorkspaceBoundaries;
