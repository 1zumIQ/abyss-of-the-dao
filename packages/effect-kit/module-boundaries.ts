import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    runtimeKind: (key) => key === './react' ? 'client' : 'browser-safe',
    grouping: 'file',
  },
  allowedEdges: {
    'effect-kit.run': ['effect-kit.failure'],
    'effect-kit.react': ['effect-kit.run'],
    'effect-kit.testing': ['effect-kit.run'],
    'effect-kit.testing-virtual-timers': ['effect-kit.timer-port'],
  },
  entryClosures: [
    // The seam for entries that must not load Effect imports nothing at all.
    {
      entry: 'effect-kit.timer-port',
      allowedRoots: ['packages/effect-kit/src/timer-port.ts'],
      forbiddenPackages: ['effect'],
    },
  ],
  srcTopLevelRoots: ['packages/effect-kit/src'],
  strictSourceRoots: ['packages/effect-kit/src'],
} satisfies WorkspaceBoundaries;
