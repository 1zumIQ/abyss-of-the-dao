import type { WorkspaceKnipConfig } from '../../tooling/verification/code-health/knip.config.ts';

export default {
  entry: [
    'src/entrypoints/*.ts',
    'tooling/build/zod-global-shim.ts',
    'e2e/**/*.{config,spec}.ts',
    'e2e/character-creator/{seed-fixture,serve-fixture,run-artifact-acceptance}.ts',
  ],
  // Publishing tooling runs `pnpm exec wrangler` as a subprocess.
  ignoreDependencies: ['wrangler'],
} satisfies WorkspaceKnipConfig;
