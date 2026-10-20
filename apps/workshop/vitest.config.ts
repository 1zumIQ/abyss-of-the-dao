import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { vitestMaxWorkers } from '@daoyuan/config/testing/vitest-budget';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  resolve: {
    tsconfigPaths: true,
    alias: [
      {
        find: /^@\//u,
        replacement: fileURLToPath(new URL('./src/', import.meta.url)),
      },
      {
        find: '#test/pglite-database',
        replacement: fileURLToPath(
          new URL('./tooling/testing/pglite-database.ts', import.meta.url),
        ),
      },
      {
        find: 'server-only',
        replacement: '@daoyuan/config/testing/server-only',
      },
      // Provider imports resolve to the Cloudflare leaves; Node tests replace
      // only the Workers runtime modules those leaves import.
      {
        find: /^cloudflare:workers$/u,
        replacement: fileURLToPath(
          new URL('./tooling/testing/cloudflare-workers-stub.ts', import.meta.url),
        ),
      },
      {
        find: /^cloudflare:workflows$/u,
        replacement: fileURLToPath(
          new URL('./tooling/testing/cloudflare-workflows-stub.ts', import.meta.url),
        ),
      },
    ],
  },
  ssr: {
    noExternal: ['next-intl', 'nuqs'],
  },
  test: {
    globals: false,
    clearMocks: true,
    environment: 'node',
    maxWorkers: vitestMaxWorkers,
    pool: 'forks',
    // PGlite integration work is CPU-bound and shares the machine with other
    // workspace test pools during the root Turbo gate.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    include: [
      'src/**/*.test.ts',
      'src/**/*.test.tsx',
      'tooling/**/*.test.ts',
      'tooling/**/*.test.tsx',
    ],
    exclude: ['**/*.workflow.integration.test.ts', '**/*.workers.test.ts'],
    setupFiles: [
      '@daoyuan/config/testing/vitest-setup',
      './tooling/testing/setup/vitest-setup.ts',
      '@daoyuan/config/testing/fail-on-unexpected-console',
    ],
  },
});
