import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

/**
 * Static analyses that App build plugins and the repository's boundary
 * validation share. Apps depend on it instead of Verification.
 */
export default {
  packageEntries: { runtimeKind: 'build', grouping: 'file' },
  allowedEdges: {
    'build-analysis.import-graph': ['build-analysis.module-resolver'],
    'build-analysis.static-chunk-closure': ['build-analysis.import-graph'],
  },
  strictSourceRoots: ['tooling/build-analysis/src'],
} satisfies WorkspaceBoundaries;
