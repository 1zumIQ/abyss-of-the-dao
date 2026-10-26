import react from '@vitejs/plugin-react';
import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// Components and the suites that exercise browser state need a DOM; data and
// server suites use Node's native web APIs.
const browserTests = [
  'src/**/*.test.tsx',
];

export default defineDaoyuanVitestConfig({
  plugins: [react()],
  // nuqs' Next adapter reads the router through next/navigation; bundling it
  // lets the suites' navigation mock reach that import.
  ssr: {
    noExternal: ['nuqs'],
  },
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
