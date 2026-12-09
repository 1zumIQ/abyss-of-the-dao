import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// PGlite repository suites are CPU-bound, so the pool shares the worker budget.
export default defineDaoyuanVitestConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // Workshop code reports to the reporter every Workshop entry installs; tests capture it.
    setupFiles: ['@daoyuan/workshop-observability/testing/vitest-setup'],
  },
}, { heavy: true });
