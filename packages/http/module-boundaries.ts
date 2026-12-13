import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    // Request body, origin and browser-write mechanisms run in any runtime;
    // each delivery configures which origins it trusts.
    runtimeKind: 'browser-safe',
    grouping: 'file',
  },
  allowedEdges: {
    'http.browser-write': ['http.origins'],
    'http.request-body': ['effect-kit.ports'],
  },
  srcTopLevelRoots: ['packages/http/src'],
  strictSourceRoots: ['packages/http/src'],
} satisfies WorkspaceBoundaries;
