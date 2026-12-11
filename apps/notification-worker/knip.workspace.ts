import type { WorkspaceKnipConfig } from '../../tooling/verification/code-health/knip.config.ts';

export default {
  entry: ['src/server-only-marker.ts'],
  // The development launcher runs Wrangler's binary by path.
  ignoreDependencies: ['wrangler'],
} satisfies WorkspaceKnipConfig;
