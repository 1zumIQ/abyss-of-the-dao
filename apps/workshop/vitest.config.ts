import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  resolve: {
    tsconfigPaths: true,
    alias: {
      '#test/pglite-database': fileURLToPath(
        new URL('./tooling/testing/pglite-database.ts', import.meta.url),
      ),
      'server-only': '@daoyuan/config/testing/server-only',
    },
  },
  test: {
    globals: false,
    clearMocks: true,
    environment: 'node',
    // Bound concurrent PGlite files while Turbo runs the other workspaces.
    maxWorkers: '33%',
    pool: 'forks',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    exclude: ['**/*.workflow.integration.test.ts'],
    setupFiles: ['@daoyuan/config/testing/vitest-setup'],
  },
});
