import react from '@vitejs/plugin-react';
import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// The custom element, its host and the Markdown section need a DOM; term
// matching runs on Node's native APIs without loading the shared DOM setup.
const browserTests = [
  'src/**/*.test.tsx',
  'src/element/term-popover-element.test.ts',
  'src/element/term-popover-host.test.ts',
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
  },
});
