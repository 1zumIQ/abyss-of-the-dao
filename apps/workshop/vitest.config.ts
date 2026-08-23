import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

function resolveConfigRelativePath(pathname: string): string {
  return fileURLToPath(new URL(pathname, import.meta.url));
}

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
    ],
  },
  ssr: {
    noExternal: ['nuqs'],
  },
  test: {
    globals: false,
    clearMocks: true,
    environment: 'node',
    // Bound concurrent PGlite files while Turbo runs the other workspaces.
    maxWorkers: '33%',
    pool: 'forks',
    // PGlite integration work is CPU-bound and shares the machine with other
    // workspace test pools during the root Turbo gate.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    forceRerunTriggers: [
      resolveConfigRelativePath('../../pnpm-lock.yaml'),
      resolveConfigRelativePath('../../pnpm-workspace.yaml'),
      resolveConfigRelativePath('../../tsconfig.json'),
      resolveConfigRelativePath('../../packages/config/package.json'),
      resolveConfigRelativePath('../../packages/config/tsconfig/**'),
      resolveConfigRelativePath(
        '../../packages/config/testing/vitest-setup.ts',
      ),
      resolveConfigRelativePath(
        '../../packages/config/testing/fail-on-unexpected-console.ts',
      ),
      resolveConfigRelativePath(
        '../../packages/config/testing/intersection-observer.ts',
      ),
      resolveConfigRelativePath('./package.json'),
      resolveConfigRelativePath('./tooling/testing/vitest-setup.ts'),
      resolveConfigRelativePath('./tsconfig*.json'),
      resolveConfigRelativePath('./vite.config.ts'),
      resolveConfigRelativePath('./vitest.config.ts'),
    ],
    include: [
      'src/**/*.test.ts',
      'src/**/*.test.tsx',
      'tooling/**/*.test.ts',
      'tooling/**/*.test.tsx',
    ],
    exclude: ['**/*.workflow.integration.test.ts', '**/*.workers.test.ts'],
    setupFiles: [
      '@daoyuan/config/testing/vitest-setup',
      './tooling/testing/vitest-setup.ts',
      '@daoyuan/config/testing/fail-on-unexpected-console',
    ],
  },
});
