import { fileURLToPath } from 'node:url';

import { vitestMaxWorkers } from '@daoyuan/config/testing/vitest-budget';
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
    maxWorkers: vitestMaxWorkers,
    pool: 'forks',
    // Card-manifest and dataset regeneration is CPU-bound and shares the
    // machine with other workspace test pools during the root Turbo gate.
    testTimeout: 30_000,
  },
});
