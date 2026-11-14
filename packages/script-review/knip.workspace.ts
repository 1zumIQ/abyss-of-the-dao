import type { WorkspaceKnipConfig } from '../../tooling/verification/code-health/knip.config.ts';

export default {
  // Docker executes this file directly.
  entry: ['src/sandbox/runner.ts'],
} satisfies WorkspaceKnipConfig;
