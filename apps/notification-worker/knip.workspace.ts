import type { WorkspaceKnipConfig } from '../../tooling/verification/code-health/knip.config.ts';

export default {
  entry: ['src/server-only-marker.ts'],
} satisfies WorkspaceKnipConfig;
