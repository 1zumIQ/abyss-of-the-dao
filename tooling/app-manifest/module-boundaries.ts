import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

/**
 * The contract between each App's `daoyuan.config.ts` and the CLI. Apps
 * depend on it instead of the CLI; the CLI loads their declarations by path.
 */
export default {
  packageEntries: { runtimeKind: 'build', grouping: 'file' },
  allowedEdges: {
    'app-manifest.declaration': ['app-manifest.provisions'],
    'app-manifest.provisions': ['cli.target', 'cloudflare-waf.sync'],
  },
  strictSourceRoots: ['tooling/app-manifest/src'],
} satisfies WorkspaceBoundaries;
