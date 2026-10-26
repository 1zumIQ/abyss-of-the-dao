import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// Provider clients are mocked; the Upstash provider contract runs from Wiki.
export default defineDaoyuanVitestConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
