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
    'http.ingress-rate-limit': ['effect-kit.ports', 'monitoring.failure-reference', 'monitoring.repeated-failures'],
    'http.request-body': ['effect-kit.ports'],
  },
  strictSourceRoots: ['packages/http/src'],
} satisfies WorkspaceBoundaries;
