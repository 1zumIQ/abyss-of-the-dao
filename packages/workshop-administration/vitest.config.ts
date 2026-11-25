import react from '@vitejs/plugin-react';
import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// Contract and operation suites run on Node; view suites opt into jsdom per file.
export default defineDaoyuanVitestConfig({
  plugins: [react()],
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    setupFiles: ['./vitest.setup.ts'],
  },
});
