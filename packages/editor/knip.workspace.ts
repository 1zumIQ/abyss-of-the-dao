import type { WorkspaceKnipConfig } from '../../tooling/verification/code-health/knip.config.ts';

export default {
  // Browser entrypoints and the manual layout preview are loaded by URL.
  entry: ['e2e/fixtures/entry-layout/preview.ts', 'e2e/**/*.spec.ts', 'e2e/**/app.tsx', 'e2e/**/*.css', 'e2e/**/playwright.config.ts'],
} satisfies WorkspaceKnipConfig;
