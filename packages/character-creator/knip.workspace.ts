import type { WorkspaceKnipConfig } from '../../tooling/verification/code-health/knip.config.ts';

export default {
  entry: ['e2e/**/*.{config,spec}.ts'],
} satisfies WorkspaceKnipConfig;
