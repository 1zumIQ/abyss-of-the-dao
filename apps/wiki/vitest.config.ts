import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { vitestProbeMaxWorkers } from '@daoyuan/config/testing/vitest-budget';
import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';
import { configDefaults } from 'vitest/config';

import { cloudflareProviderAliases } from './tooling/build/platform/cloudflare-provider-aliases';

const fromProjectRoot = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// Keep the existing Node and jsdom projects separate from real workerd processes.
const probes = [
  'tooling/build/platform/wiki-image-worker.test.ts',
  'tooling/build/vinext/response-store-concurrency.test.ts',
  'tooling/build/vinext/response-store-purge-retry.test.ts',
  'tooling/build/vinext/response-store-version-key.test.ts',
];

// Components and the few TypeScript suites that exercise browser state need a
// DOM. Server, domain and tooling tests otherwise use Node's native web APIs.
const browserTests = [
  'src/**/*.test.tsx',
  'src/shared/catalog/http.test.ts',
  'src/features/modal/navigation/modal-history.test.ts',
  'src/features/modal/navigation/route-history.test.ts',
  'src/features/modal/share-landing/share-modal-handoff.test.ts',
  'tooling/**/*.test.tsx',
  'src/app/api/auth/discord/callback/route.test.ts',
  'src/app/api/auth/discord/start/route.test.ts',
  'src/instrumentation-client.test.ts',
  'tooling/build/vinext/browser-route-manifest.test.ts',
  'tooling/build/vinext/interception-ownership.test.ts',
  'tooling/build/vinext/prefetch-cache.test.ts',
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
        replacement: fromProjectRoot('./src/platform/publishing/config/agent-friendly.mjs'),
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
          exclude: [...browserTests, ...probes],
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
      {
        extends: true,
        test: {
          name: 'probes',
          pool: 'forks',
          environment: 'node',
          include: probes,
          maxWorkers: vitestProbeMaxWorkers,
          sequence: { groupOrder: 1 },
        },
      },
    ],
    setupFiles: ['./tooling/testing/vitest-setup.ts'],
    // The run's directory for the builtin Wiki catalog listing (`tooling/testing/cloudflare-workers.ts`).
    globalSetup: ['./tooling/testing/builtin-wiki-catalog-run.ts'],
  },
}, { heavy: true });
