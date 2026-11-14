import type { WorkspaceKnipConfig } from '../../tooling/verification/code-health/knip.config.ts';

export default {
  // Browser entrypoints are bundled from fixture URLs rather than static imports.
  entry: ['e2e/**/*.spec.ts', 'e2e/**/app.tsx', 'e2e/**/*.css', 'e2e/fixtures/http-host-crypto/{page,worker}.ts'],
} satisfies WorkspaceKnipConfig;
