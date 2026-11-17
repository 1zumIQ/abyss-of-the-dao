import type { WorkspaceKnipConfig } from '../../tooling/verification/code-health/knip.config.ts';

export default {
  // Runtime's native-install browser spec bundles its own protocol fixture.
  entry: ['src/entrypoint/__fixtures__/*.ts', 'e2e/**/*.{config,spec}.ts'],
} satisfies WorkspaceKnipConfig;
