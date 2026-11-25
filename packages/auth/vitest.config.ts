import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// The Auth client provider and the OAuth callback page require a DOM.
const browserTests = [
  'src/wiki/client/AuthProvider.test.tsx',
  'src/wiki/discord-oauth/callback-response.test.ts',
];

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
