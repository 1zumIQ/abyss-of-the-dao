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
    'embed.protocol': ['schema.versioned-envelope'],
  },
  srcTopLevelRoots: [root],
  strictSourceRoots: [root],
} satisfies WorkspaceBoundaries;
