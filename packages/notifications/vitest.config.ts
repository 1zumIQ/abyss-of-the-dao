import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    clearMocks: true,
    environment: 'node',
    globals: false,
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    setupFiles: [
      '@daoyuan/config/testing/vitest-setup',
      '@daoyuan/config/testing/fail-on-unexpected-console',
    ],
  },
});
