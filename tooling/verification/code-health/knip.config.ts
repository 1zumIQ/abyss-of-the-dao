import type { KnipConfig } from 'knip';

/**
 * Unused files, exports and dependencies across the workspace graph.
 *
 * Plugins discover framework, test and config entries. The entries below are
 * the ones only reachable through esbuild `entryPoints`, Vitest aliases, Node
 * `--import` hooks, fixture servers or documented manual runbooks. Each
 * workspace's `module-boundaries.ts` is loaded by the boundary registry, and
 * its `frozen-fixtures.ts` by the versioned-codec inventory, rather than
 * imported. Run from the repository root via
 * `pnpm validate:unused`.
 */
/** App declarations, which the CLI kernel loads by path (see its `kernel/declarations.ts`). */
const DECLARATION = 'daoyuan.config.ts';

const config: KnipConfig = {
  ignoreDependencies: [
    // Workers runtime modules (`cloudflare:workers`) are not npm packages.
    'cloudflare',
    // Keep its @babel/core subtree to preserve `next`'s optional peer context.
    // Removing it from apps splits Wiki's `vinext` from the copy resolved by
    // @vinext/cloudflare.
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
    'apps/check-ip': {
      entry: ['module-boundaries.ts', DECLARATION],
    },
    'apps/notification-worker': {
      entry: ['module-boundaries.ts', 'src/server-only-marker.ts', DECLARATION],
    },
    'apps/scripts': {
      entry: [
        'module-boundaries.ts',
        'frozen-fixtures.ts',
        DECLARATION,
        'src/entrypoints/*.ts',
        'tooling/build/zod-global-shim.ts',
        'e2e/**/*.{config,spec}.ts',
        'e2e/character-creator/{seed,serve}-fixture.ts',
      ],
      // Publishing tooling runs `pnpm exec wrangler` as a subprocess.
      ignoreDependencies: ['wrangler'],
    },
    'apps/wiki': {
      entry: [
        'module-boundaries.ts',
        'frozen-fixtures.ts',
        DECLARATION,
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
    },
    'apps/workshop': {
      entry: [
        'module-boundaries.ts',
        'frozen-fixtures.ts',
        DECLARATION,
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
    },
    'e2e': {
      entry: [
        'module-boundaries.ts',
        'fixtures/*-client.tsx',
        'fixtures/mobile-controls/{app.tsx,preview.ts}',
        'fixtures/modal-layout-ssr.tsx',
        'fixtures/cookie-auth-browser.ts',
        'fixtures/dpop-auth-repositories.ts',
      ],
    },
    'packages/*': {
      // Every package has a boundary registry; only codec owners have frozen-fixture registrations.
      entry: ['{module-boundaries,frozen-fixtures}.ts'],
    },
    'packages/ui': {
      // Browser entrypoints are bundled from fixture URLs rather than static imports.
      entry: ['module-boundaries.ts', 'e2e/**/*.spec.ts', 'e2e/**/app.tsx', 'e2e/**/*.css', 'e2e/**/playwright.config.ts'],
    },
    'packages/editor': {
      // Browser entrypoints and the manual layout preview are loaded by URL.
      entry: ['module-boundaries.ts', 'frozen-fixtures.ts', 'e2e/fixtures/entry-layout/preview.ts', 'e2e/**/*.spec.ts', 'e2e/**/app.tsx', 'e2e/**/*.css', 'e2e/**/playwright.config.ts'],
    },
    'packages/cache': {
      entry: ['module-boundaries.ts'],
    },
    'packages/script-review': {
      // Docker executes this file directly.
      entry: ['module-boundaries.ts', 'frozen-fixtures.ts', 'src/sandbox/runner.ts'],
    },
    'packages/registry': {
      // Browser entrypoints are bundled from fixture URLs rather than static imports.
      entry: ['module-boundaries.ts', 'frozen-fixtures.ts', 'e2e/**/*.spec.ts', 'e2e/**/app.tsx', 'e2e/**/*.css'],
    },
    'packages/previewer': {
      // Browser entrypoints are bundled from fixture URLs rather than static imports.
      entry: ['module-boundaries.ts', 'e2e/**/*.spec.ts', 'e2e/**/app.tsx', 'e2e/**/*.css', 'e2e/fixtures/http-host-crypto/{page,worker}.ts'],
    },
    'packages/notifications': {
      // Browser entrypoints are bundled from fixture URLs rather than static imports.
      entry: ['module-boundaries.ts', 'e2e/**/*.spec.ts', 'e2e/**/app.tsx', 'e2e/**/*.css', 'e2e/**/playwright.config.ts'],
    },
    'packages/workshop-client': {
      // Browser entrypoints are bundled from fixture URLs rather than static imports.
      entry: ['module-boundaries.ts', 'e2e/**/*.spec.ts', 'e2e/**/app.tsx', 'e2e/**/*.css', 'e2e/**/playwright.config.ts'],
    },
    'packages/character-creator': {
      entry: ['module-boundaries.ts', 'frozen-fixtures.ts', 'e2e/**/*.{config,spec}.ts'],
    },
    'packages/tavern-runtime': {
      // Runtime's native-install browser spec bundles its own protocol fixture.
      entry: ['module-boundaries.ts', 'frozen-fixtures.ts', 'src/entrypoint/__fixtures__/*.ts', 'e2e/**/*.{config,spec}.ts'],
    },
    'packages/card-data': {
      entry: ['module-boundaries.ts', DECLARATION],
    },
    'packages/data': {
      entry: ['module-boundaries.ts', 'frozen-fixtures.ts', DECLARATION],
      // Image maintenance tooling runs `pnpm exec wrangler` as a subprocess.
      ignoreDependencies: ['wrangler'],
    },
    'tooling/app-manifest': {
      entry: ['module-boundaries.ts'],
    },
    'tooling/build-analysis': {
      entry: ['module-boundaries.ts'],
    },
    'tooling/cli': {
      entry: ['module-boundaries.ts'],
    },
    'tooling/daoyuan-ops-cli': {
      // The operation worker imports every implementation, and the supervisor
      // test's fixture operations and declarations, by module path.
      entry: ['module-boundaries.ts', 'src/domains/**/*.ts', 'src/kernel/testing/**/*.ts'],
    },
    'tooling/response-store': {
      entry: ['module-boundaries.ts'],
    },
    'tooling/workers-builds': {
      entry: ['module-boundaries.ts'],
    },
    'tooling/dev': {
      entry: ['error-pages/next-stubs.tsx'],
    },
    'tooling/verification': {
      // Oxlint loads these JS plugins from the root native configuration.
      entry: ['oxlint-boundaries.mjs', 'oxlint-compat.mjs'],
    },
  },
};

export default config;
