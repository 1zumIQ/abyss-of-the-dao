import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// Release lifecycle models and execution policies run on Node without a DOM.
export default defineDaoyuanVitestConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
