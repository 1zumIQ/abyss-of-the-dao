import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

export default defineDaoyuanVitestConfig({
  test: {
    // Native threads preserve the Error/Web Crypto realms these tests assert.
    pool: 'threads',
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
