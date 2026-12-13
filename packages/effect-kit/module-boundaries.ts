import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    runtimeKind: (key) => key === './react' || key === './testing/react' ? 'client' : 'browser-safe',
    grouping: 'file',
  },
  allowedEdges: {
    'effect-kit.run': ['effect-kit.defect', 'effect-kit.failure', 'effect-kit.failure-spans'],
    'effect-kit.timer-runner': ['effect-kit.run', 'effect-kit.timer-port'],
    'effect-kit.timers': ['effect-kit.defect', 'effect-kit.run', 'effect-kit.timer-port'],
    'effect-kit.lifetime': ['effect-kit.defect', 'effect-kit.dom', 'effect-kit.failure', 'effect-kit.run', 'effect-kit.timers'],
    'effect-kit.react': ['effect-kit.lifetime', 'effect-kit.run'],
    'effect-kit.ports': ['effect-kit.run'],
    'effect-kit.testing': ['effect-kit.run'],
    'effect-kit.testing-react': ['effect-kit.react', 'effect-kit.run', 'effect-kit.testing'],
    'effect-kit.testing-virtual-timers': ['effect-kit.timer-port'],
  },
  entryClosures: [
    // The seams for entries that must not load Effect import nothing at all.
    {
      entry: 'effect-kit.timer-port',
      allowedRoots: ['packages/effect-kit/src/timer-port.ts'],
      forbiddenPackages: ['effect'],
    },
    {
      entry: 'effect-kit.failure-spans',
      allowedRoots: ['packages/effect-kit/src/failure-spans.ts'],
      forbiddenPackages: ['effect'],
    },
    {
      entry: 'effect-kit.defect',
      allowedRoots: ['packages/effect-kit/src/defect.ts'],
      forbiddenPackages: ['effect'],
    },
  ],
  srcTopLevelRoots: ['packages/effect-kit/src'],
  strictSourceRoots: ['packages/effect-kit/src'],
} satisfies WorkspaceBoundaries;
