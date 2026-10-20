import react from '@vitejs/plugin-react';
import vue from '@vitejs/plugin-vue';
import { vitestMaxWorkers } from '@daoyuan/config/testing/vitest-budget';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react(), vue()],
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    clearMocks: true,
    environment: 'jsdom',
    globals: false,
    // Capacity cases retain large payloads; bound competing file workers.
    maxWorkers: vitestMaxWorkers,
    include: [
      'src/**/*.test.{ts,tsx}',
      'tooling/**/*.test.{ts,tsx}',
      'e2e/**/*.test.{ts,tsx}',
    ],
    setupFiles: ['@daoyuan/config/testing/vitest-setup'],
  },
});
