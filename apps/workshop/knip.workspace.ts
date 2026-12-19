import type { WorkspaceKnipConfig } from '../../tooling/verification/code-health/knip.config.ts';

export default {
  entry: [
    'tooling/build/registry-gate.ts',
    'tooling/testing/browser-fixtures/**/*.{ts,tsx,css}',
    'tooling/testing/browser-tests/**/*.ts',
    'tooling/testing/e2e/*.{ts,tsx}',
    'tooling/testing/*.{ts,mjs}',
    // Environment-specific drizzle-kit configs require database secrets
    // to load, so they are analysed as source instead.
    'drizzle.{preview,production}.config.ts',
    // Type declaration for the build-time MJS helper imported by Vite.
    'registry-build-trust-root.d.mts',
  ],
  // tsrs runs through run-parallel; shared PostCSS configuration resolves
  // its plugin by name from the consuming App, as in Wiki.
  ignoreDependencies: ['tsrs', '@tailwindcss/postcss', 'postcss'],
  typescript: { config: ['tsconfig*.json'] },
} satisfies WorkspaceKnipConfig;
