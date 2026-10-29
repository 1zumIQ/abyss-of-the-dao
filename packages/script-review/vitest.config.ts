import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// Attempt repositories run against migrated PGlite databases, so the pool
// shares the worker budget.
export default defineDaoyuanVitestConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
}, { heavy: true });
