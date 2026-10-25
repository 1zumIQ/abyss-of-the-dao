import react from '@vitejs/plugin-react';
import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// Components and the suites that exercise browser state need a DOM; data and
// server suites use Node's native web APIs.
const browserTests = [
  'src/**/*.test.tsx',
  'src/client/http.test.ts',
];

export default defineDaoyuanVitestConfig({
  plugins: [react()],
  test: {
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
