import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    // One explicitly addressed Workflow start runs on the server.
    runtimeKind: 'server',
    grouping: 'package',
  },
  allowedEdges: {
    'workflow-dispatch': [
      'schema.canonical-json-identity',
      'schema.text',
      'schema.versioned-envelope',
      'workshop-observability.server',
    ],
  },
  srcTopLevelRoots: ['packages/workflow-dispatch/src'],
  strictSourceRoots: ['packages/workflow-dispatch/src'],
} satisfies WorkspaceBoundaries;
