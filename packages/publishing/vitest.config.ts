import react from '@vitejs/plugin-react';
import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// Markdown rendering, negotiation and knowledge search run on Node's native
// APIs; the agent tool registration needs a DOM.
const browserTests = ['src/**/*.test.tsx'];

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
