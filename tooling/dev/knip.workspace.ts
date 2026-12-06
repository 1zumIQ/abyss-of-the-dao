import type { WorkspaceKnipConfig } from '../../tooling/verification/code-health/knip.config.ts';

export default {
  entry: ['error-pages/next-stubs.tsx', 'run-development.ts'],
} satisfies WorkspaceKnipConfig;
