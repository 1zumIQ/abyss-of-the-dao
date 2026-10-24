import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';
import { configDefaults } from 'vitest/config';

import { cloudflareProviderAliases } from './tooling/platform/cloudflare-provider-aliases';

const fromProjectRoot = (path: string) => fileURLToPath(new URL(path, import.meta.url));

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

export default defineDaoyuanVitestConfig({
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
    exclude: [
      ...configDefaults.exclude,
      'scratch/**',
      '.worktrees/**',
    ],
    projects: [
      {
        test: {
          name: 'node',
          pool: 'threads',
          environment: 'node',
          include: ['src/**/*.test.ts', 'tooling/**/*.test.ts'],
          exclude: browserTests,
        },
      },
      {
        test: {
          name: 'browser',
          // Browser auth tests use real BroadcastChannels shared by threads.
          pool: 'forks',
          environment: 'jsdom',
          include: browserTests,
          // Vinext's optimistic router reads import.meta.env, which only Vite-transformed modules define.
          server: { deps: { inline: [/vinext\/dist\/server\/app-optimistic-routing\.js$/u] } },
        },
      },
    ],
    setupFiles: ['./tooling/testing/vitest-setup.ts'],
  },
}, { heavy: true });
