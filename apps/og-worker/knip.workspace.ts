import type { WorkspaceKnipConfig } from '../../tooling/verification/code-health/knip.config.ts';

export default {
  // Wrangler's configuration names the marker as an alias.
  entry: ['src/server-only-marker.ts'],
  // The development launcher runs Wrangler's binary by path.
  ignoreDependencies: ['wrangler'],
} satisfies WorkspaceKnipConfig;
