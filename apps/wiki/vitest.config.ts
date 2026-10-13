import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { configDefaults, defineConfig } from 'vitest/config';

import { cloudflareProviderAliases } from './tooling/platform/cloudflare-provider-aliases';

const fromProjectRoot = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const serverOnlyMarkerPath = fileURLToPath(
  import.meta.resolve('@daoyuan/config/testing/server-only'),
);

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
    noExternal: ['nuqs', '@vinext/cloudflare'],
  },
  test: {
    clearMocks: true,
    environment: 'jsdom',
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
    include: [
      'src/**/*.test.{ts,tsx}',
      'tooling/**/*.test.{ts,tsx}',
    ],
    setupFiles: [
      '@daoyuan/config/testing/vitest-setup',
      './tooling/testing/vitest-setup.ts',
      '@daoyuan/config/testing/fail-on-unexpected-console',
    ],
  },
});
