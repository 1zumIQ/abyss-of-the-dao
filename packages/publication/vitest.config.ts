import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// Release lifecycle models, PGlite repositories and the workerd artifact
// build are CPU-bound, so the pool shares the worker budget.
export default defineDaoyuanVitestConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
}, { heavy: true });
