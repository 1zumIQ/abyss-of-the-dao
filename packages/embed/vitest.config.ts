import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// Suites that read a document or window opt into jsdom per file.
export default defineDaoyuanVitestConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
