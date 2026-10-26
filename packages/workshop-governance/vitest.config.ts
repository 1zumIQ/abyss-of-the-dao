import react from '@vitejs/plugin-react';
import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// PGlite repository suites are CPU-bound, so the pool shares the worker budget;
// component suites opt into jsdom per file.
export default defineDaoyuanVitestConfig({
  plugins: [react()],
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    setupFiles: ['./vitest.setup.ts'],
  },
}, { heavy: true });
