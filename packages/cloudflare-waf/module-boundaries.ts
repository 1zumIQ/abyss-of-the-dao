import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: { runtimeKind: 'build', grouping: 'file' },
  allowedEdges: {
    'cloudflare-waf.rules': ['cloudflare-waf.fingerprint'],
    'cloudflare-waf.waf-client': ['cloudflare-waf.rules', 'effect-kit.ports', 'effect-kit.run'],
    'cloudflare-waf.sync': ['cloudflare-waf.rules', 'cloudflare-waf.waf-client', 'effect-kit.ports', 'effect-kit.run'],
  },
  srcTopLevelRoots: ['packages/cloudflare-waf/src'],
  strictSourceRoots: ['packages/cloudflare-waf/src'],
} satisfies WorkspaceBoundaries;
