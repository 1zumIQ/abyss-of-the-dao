import react from '@vitejs/plugin-react';
import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// PGlite repositories, signed snapshot publication and virtualized directory
// views are CPU-bound, so the pool shares the worker budget; view suites opt
// into jsdom per file.
export default defineDaoyuanVitestConfig({
  plugins: [react()],
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    setupFiles: ['./vitest.setup.ts'],
  },
}, {
  heavy: true,
  probes: [
    'src/server/publication/publication-memory.test.ts',
    'src/server/publication/publication-runtime.workerd.test.ts',
    'src/server/publication/release-preparation-memory.test.ts',
  ],
});
