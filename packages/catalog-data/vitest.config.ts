import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

const serverOnlyMarkerPath = fileURLToPath(
  import.meta.resolve('@daoyuan/config/testing/server-only'),
);

export default defineConfig({
  resolve: {
    alias: [
      {
        find: /^server-only$/u,
        replacement: serverOnlyMarkerPath,
      },
    ],
  },
  test: {
    clearMocks: true,
    environment: 'node',
    globals: false,
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    pool: 'forks',
    maxWorkers: 1,
    fileParallelism: false,
  },
});
