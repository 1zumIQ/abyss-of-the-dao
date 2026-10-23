import type { KnipConfig } from 'knip';

/**
 * Unused files, exports and dependencies across the workspace graph.
 *
 * Plugins discover framework, test and config entries. The entries below are
 * the ones only reachable through esbuild `entryPoints`, Vitest aliases, Node
 * `--import` hooks, fixture servers or documented manual runbooks. Run from
 * the repository root via `pnpm validate:unused`.
 */
const config: KnipConfig = {
  ignoreDependencies: [
    // Workers runtime modules (`cloudflare:workers`) are not npm packages.
    'cloudflare',
    // ESLint loads it through @daoyuan/config, but its @babel/core subtree
    // fixes the optional peer context of `next`. Dropping it from every app
    // splits Wiki's `vinext` from the copy @vinext/cloudflare resolves.
    'eslint-config-next',
  ],
  // Spawned by the cookie-auth fixture server to mint local TLS material.
  ignoreBinaries: ['openssl'],
  workspaces: {
    '.': {
      entry: ['.agents/hooks/*.cjs'],
      // The native toolchain lets pnpm build sharp from source when no
      // prebuilt binary matches; ESLint serves the root flat config to editors.
      ignoreDependencies: ['eslint', 'node-addon-api', 'node-gyp', 'sharp'],
    },
    'apps/check-ip': {},
    'apps/scripts': {
      entry: [
        'src/entrypoints/*.ts',
        'src/modules/catalog/terms/widget/entrypoint/{loader,preview-loader}.ts',
        'src/modules/character-creator/main.ts',
        // Its own bundle, imported at runtime as an external module.
        'src/modules/workshop/tavern/runtime/daoyuan-workshop-sentry.ts',
        'src/modules/workshop/tavern/entrypoint/__fixtures__/*.ts',
        'tooling/zod-global-shim.ts',
        'e2e/**/*.{config,spec}.ts',
        'e2e/character-creator/{seed,serve}-fixture.ts',
      ],
      // Publishing tooling runs `pnpm exec wrangler` as a subprocess.
      ignoreDependencies: ['wrangler'],
    },
    'apps/wiki': {
      entry: [
        'tooling/browser-fixtures/**/*.{ts,tsx}',
        'tooling/platform/wiki-image-worker-fixture.ts',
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
    },
    'apps/workshop': {
      entry: [
        'tooling/browser-fixtures/**/*.{ts,tsx,css}',
        'tooling/browser-tests/**/*.ts',
        'tooling/e2e/*.{ts,tsx}',
        'tooling/testing/*.{ts,mjs}',
        // Environment-specific drizzle-kit configs require database secrets
        // to load, so they are analysed as source instead.
        'drizzle.{preview,production}.config.ts',
      ],
      ignore: ['generated/**'],
      // Typecheck passes these through run-parallel, which Knip cannot read.
      ignoreDependencies: ['tsrs'],
      typescript: { config: ['tsconfig*.json'] },
    },
    'e2e': {
      entry: [
        'fixtures/*-client.tsx',
        'fixtures/modal-layout-ssr.tsx',
        'fixtures/cookie-auth-browser.ts',
        'fixtures/dpop-auth-repositories.ts',
      ],
      // Fixture bundles resolve React through Workshop's `nodePaths` so they
      // render with the same React instance as the components under test.
      ignoreDependencies: ['react', 'react-dom'],
    },
    'packages/*': {},
    'packages/catalog-data': {
      // Image maintenance tooling runs `pnpm exec wrangler` as a subprocess.
      ignoreDependencies: ['wrangler'],
    },
    'tooling/dev': {
      entry: ['error-pages/next-stubs.tsx'],
      // The stubs are aliased into each app's Vite build and use its React.
      ignoreDependencies: ['react'],
    },
    'tooling/verification': {},
  },
};

export default config;
