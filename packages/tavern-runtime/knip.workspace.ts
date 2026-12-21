import type { WorkspaceKnipConfig } from '../../tooling/verification/code-health/knip.config.ts';

export default {
  // Runtime's native-install browser spec bundles its own protocol fixture.
  // `pnpm benchmark:tavern-save` runs the benchmark config by path.
  entry: ['src/entrypoint/__fixtures__/*.ts', 'e2e/**/*.{config,spec,worker}.ts', 'testing/performance/vitest.config.ts', 'testing/performance/*.benchmark.ts'],
} satisfies WorkspaceKnipConfig;
