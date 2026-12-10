import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

const browserTests = ['src/**/*.test.tsx'];

export default defineDaoyuanVitestConfig({
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          include: ['src/**/*.test.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'browser',
          environment: 'jsdom',
          include: browserTests,
        },
      },
    ],
  },
});
