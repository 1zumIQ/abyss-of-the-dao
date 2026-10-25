import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// The draft change model and its command contracts run on Node without a DOM.
export default defineDaoyuanVitestConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
