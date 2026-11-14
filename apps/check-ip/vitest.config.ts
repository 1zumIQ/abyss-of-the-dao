import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

export default defineDaoyuanVitestConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'tooling/**/*.test.ts'],
  },
});
