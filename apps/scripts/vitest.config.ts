import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    clearMocks: true,
    environment: 'jsdom',
    globals: false,
    include: [
      'src/**/*.test.{ts,tsx}',
      'tooling/**/*.test.{ts,tsx}',
      'e2e/**/*.test.{ts,tsx}',
    ],
    setupFiles: ['@daoyuan/config/testing/vitest-setup'],
  },
});
