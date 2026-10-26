import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// PGlite migration work is CPU-bound, so the pool shares the worker budget.
export default defineDaoyuanVitestConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'testing/**/*.test.ts', 'tooling/**/*.test.ts'],
  },
}, { heavy: true });
