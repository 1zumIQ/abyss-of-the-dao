import react from '@vitejs/plugin-react';
import vue from '@vitejs/plugin-vue';
import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// Capacity cases retain large payloads, so the pool shares the worker budget.
export default defineDaoyuanVitestConfig({
  plugins: [react(), vue()],
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    pool: 'threads',
    environment: 'jsdom',
    include: [
      'src/**/*.test.{ts,tsx}',
      'tooling/**/*.test.{ts,tsx}',
      'e2e/**/*.test.{ts,tsx}',
    ],
  },
}, {
  heavy: true,
  allowUnexpectedConsole: 'Tavern controller, host and character-creator failure tests '
    + 'still log their failures without capturing them (67 tests).',
});
