import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// Rule and verification tests use Node's native APIs without a DOM.
export default defineDaoyuanVitestConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
