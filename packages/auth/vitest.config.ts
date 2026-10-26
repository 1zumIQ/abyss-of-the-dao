import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// The OAuth callback page runs its inline scripts in a DOM; every other suite
// runs on Node's native web APIs.
const browserTests = ['src/wiki/discord-oauth/callback-response.test.ts'];

export default defineDaoyuanVitestConfig({
  test: {
    // Native threads preserve the Error/Web Crypto realms these tests assert.
    pool: 'threads',
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          include: ['src/**/*.test.ts'],
          exclude: browserTests,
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
    setupFiles: ['@daoyuan/config/testing/dom-feature-setup'],
  },
});
