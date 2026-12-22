import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

const root = 'packages/embed/src';

export default {
  packageEntries: {
    // Every entry runs in a host page or an iframe and imports no React.
    runtimeKind: 'browser-safe',
    toId: 'capability-directory',
    grouping: 'directory',
    areaRoots: [`${root}/host`, `${root}/protocol`],
  },
  allowedEdges: {
    'embed.host': ['effect-kit.timer-port', 'embed.protocol'],
    'embed.protocol': ['schema.versioned-envelope'],
  },
  entryClosures: [
    // Host code runs in the Term Widget loader, the Applause CDN widget and
    // every Tavern frame; it loads no Effect. Its deadline takes a TimerPort.
    {
      entry: 'embed.host',
      allowedRoots: [
        'packages/embed/src/host',
        'packages/embed/src/protocol/regional-availability.ts',
        'packages/effect-kit/src/timer-port.ts',
      ],
      forbiddenPackages: ['effect'],
    },
  ],
  strictSourceRoots: [root],
} satisfies WorkspaceBoundaries;
