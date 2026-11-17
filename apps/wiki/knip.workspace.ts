import type { WorkspaceKnipConfig } from '../../tooling/verification/code-health/knip.config.ts';

export default {
  entry: [
    'tooling/testing/browser-fixtures/**/*.{ts,tsx}',
    'tooling/build/platform/wiki-image-worker-fixture.ts',
    // Vitest `resolve.alias` replacements.
    'tooling/testing/cloudflare-workers.ts',
    'src/shared/testing/{font-inline-bytes,png-inline-data-url}.ts',
  ],
  // The shared PostCSS config names its plugin as a string, which
  // postcss-load-config resolves from this app. tsrs is invoked
  // inside the run-parallel command strings below.
  ignoreDependencies: ['@tailwindcss/postcss', 'postcss', 'tsrs'],
  // Typecheck passes these through run-parallel, which Knip cannot read.
  typescript: { config: ['tsconfig*.json'] },
} satisfies WorkspaceKnipConfig;
