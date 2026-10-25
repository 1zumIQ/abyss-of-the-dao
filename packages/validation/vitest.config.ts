import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// Rule execution and PGlite suites are CPU-bound, so the pool shares the worker budget.
export default defineDaoyuanVitestConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
}, { heavy: true });
