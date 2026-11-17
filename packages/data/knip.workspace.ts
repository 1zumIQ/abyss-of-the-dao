import type { WorkspaceKnipConfig } from '../../tooling/verification/code-health/knip.config.ts';

export default {
  // Image maintenance tooling runs `pnpm exec wrangler` as a subprocess.
  ignoreDependencies: ['wrangler'],
} satisfies WorkspaceKnipConfig;
