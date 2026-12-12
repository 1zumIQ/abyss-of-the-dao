import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// Suites that read a document or window opt into jsdom per file.
export default defineDaoyuanVitestConfig({
  define: { __DAOYUAN_REGIONAL_APP_ORIGIN__: JSON.stringify('https://preview.example.com') },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
