import react from '@vitejs/plugin-react';
import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// Feature components need a DOM; contracts, storage and OG layout tests use
// Node's native APIs.
const browserTests = ['src/**/*.test.tsx'];

export default defineDaoyuanVitestConfig({
  plugins: [react()],
  test: {
    projects: [
      {
        test: {
          name: 'node',
          pool: 'threads',
          environment: 'node',
          include: ['src/**/*.test.ts'],
          exclude: browserTests,
        },
      },
      {
        test: {
          name: 'browser',
          environment: 'jsdom',
          include: browserTests,
        },
      },
    ],
  },
});
