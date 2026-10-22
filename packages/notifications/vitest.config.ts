import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    clearMocks: true,
    environment: 'node',
    globals: false,
    // jsdom notification flows share the machine with other workspace test
    // pools during the root Turbo gate.
    testTimeout: 30_000,
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    setupFiles: [
      '@daoyuan/config/testing/vitest-setup',
      '@daoyuan/config/testing/fail-on-unexpected-console',
    ],
  },
});
