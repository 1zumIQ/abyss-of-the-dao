import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// Markdown rendering and negotiation run on Node's native APIs without a DOM.
export default defineDaoyuanVitestConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
