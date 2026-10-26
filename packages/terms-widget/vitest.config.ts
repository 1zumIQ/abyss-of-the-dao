import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// Custom elements, DOM scanning and frames need a DOM.
export default defineDaoyuanVitestConfig({
  test: {
    pool: 'threads',
    environment: 'jsdom',
    include: ['src/**/*.test.ts'],
  },
});
