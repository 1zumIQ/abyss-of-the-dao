import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// Capacity cases retain large payloads, so the pool shares the worker budget.
export default defineDaoyuanVitestConfig({
  test: {
    pool: 'threads',
    environment: 'jsdom',
    include: ['src/**/*.test.ts'],
  },
}, {
  heavy: true,
});
