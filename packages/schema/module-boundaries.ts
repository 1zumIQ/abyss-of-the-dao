import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: { runtimeKind: 'browser-safe', grouping: 'file' },
  allowedEdges: {
    'schema.canonical-json': ['schema.text'],
  },
  entryFamilyTargets: {
    'schema-entry-family': [
      'schema.canonical-json',
      'schema.platform-provider',
      'schema.runtime-environment',
      'schema.text',
      'schema.versioned-envelope',
    ],
  },
  srcTopLevelRoots: ['packages/schema/src'],
  strictSourceRoots: ['packages/schema/src'],
} satisfies WorkspaceBoundaries;
