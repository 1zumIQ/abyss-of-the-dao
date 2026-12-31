import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

const root = 'packages/blob/src/workshop';

export default {
  packageEntries: {
    // Workshop's object-storage layout, ports and R2 adapters run on the server.
    runtimeKind: 'server',
    toId: 'capability-directory',
    grouping: 'directory',
    areaRoots: [root, `${root}/server`],
  },
  allowedEdges: {
    'blob.workshop.server': ['blob.workshop', 'domain.assets', 'schema.workshop-runtime-environment', 'effect-kit.ports', 'effect-kit.run', 'schema.origin'],
    'blob.workshop': ['content.workshop-identity', 'domain.mod-content', 'domain.registry', 'effect-kit.ports', 'effect-kit.run'],
  },
  strictSourceRoots: ['packages/blob/src'],
} satisfies WorkspaceBoundaries;
