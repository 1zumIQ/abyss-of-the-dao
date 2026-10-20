import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { configDefaults, defineConfig } from 'vitest/config';

import { cloudflareProviderAliases } from './tooling/platform/cloudflare-provider-aliases';

const fromProjectRoot = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const serverOnlyMarkerPath = fileURLToPath(
  import.meta.resolve('@daoyuan/config/testing/server-only'),
);

// Components and the few TypeScript suites that exercise browser state need a
// DOM. Server, domain and tooling tests otherwise use Node's native web APIs.
const browserTests = [
  'src/**/*.test.tsx',
  'tooling/**/*.test.tsx',
  'src/app/api/auth/discord/callback/route.test.ts',
  'src/app/api/auth/discord/start/route.test.ts',
  'src/modules/auth/discord-oauth/server/callback-response.test.ts',
  'src/modules/catalog/applause/client/client-store.test.ts',
  'src/modules/catalog/modal/client/modal-history.test.ts',
  'src/modules/catalog/modal/routes/index.test.ts',
  'src/modules/catalog/sharing/modal-opening/share-modal-handoff.test.ts',
  'src/instrumentation-client.test.ts',
  'tooling/vinext/browser-route-manifest.test.ts',
  'tooling/vinext/interception-ownership.test.ts',
  'tooling/vinext/prefetch-cache.test.ts',
];

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      ...Object.entries(cloudflareProviderAliases).map(([find, replacement]) => ({
        find,
        replacement,
      })),
      {
        find: /^@\/tooling\//u,
        replacement: fromProjectRoot('./tooling/'),
      },
      {
        find: /^@\//u,
        replacement: fromProjectRoot('./src/'),
      },
      {
        find: /^#publishing\/agent-friendly$/u,
        replacement: fromProjectRoot('./src/modules/catalog/publishing/config/agent-friendly.mjs'),
      },
      {
        find: /^#test\/global-css$/u,
        replacement: fromProjectRoot('./src/shared/testing/global-css.ts'),
      },
      {
        find: /^.+\.png\?inline$/u,
        replacement: fromProjectRoot('./src/shared/testing/png-inline-data-url.ts'),
      },
      {
        find: /^.+\.woff\?inline$/u,
        replacement: fromProjectRoot('./src/shared/testing/font-inline-bytes.ts'),
      },
      {
        find: /^server-only$/u,
        replacement: serverOnlyMarkerPath,
      },
      {
        find: /^cloudflare:workers$/u,
        replacement: fromProjectRoot('./tooling/testing/cloudflare-workers.ts'),
      },
    ],
    tsconfigPaths: true,
  },
  ssr: {
    noExternal: ['next-intl', 'nuqs', '@vinext/cloudflare'],
  },
  test: {
    clearMocks: true,
    // Bound concurrent workers while Turbo runs the other workspaces (and
    // parallel turbo test gates), matching the Workshop and catalog-data
    // suites. The gallery SSR tests otherwise exceed Vitest's 5s default.
    maxWorkers: '33%',
    pool: 'forks',
    testTimeout: 30_000,
    hookTimeout: 30_000,
    exclude: [
      ...configDefaults.exclude,
      'scratch/**',
      '.worktrees/**',
    ],
    globals: false,
    projects: [
      {
        test: {
          name: 'node',
          environment: 'node',
          include: ['src/**/*.test.ts', 'tooling/**/*.test.ts'],
          exclude: browserTests,
        },
      },
      {
        test: {
          name: 'browser',
          environment: 'jsdom',
          include: browserTests,
        },
      },
    ],
    setupFiles: [
      '@daoyuan/config/testing/vitest-setup',
      './tooling/testing/vitest-setup.ts',
      '@daoyuan/config/testing/fail-on-unexpected-console',
    ],
  },
});
