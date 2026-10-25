import react from '@vitejs/plugin-react';
import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// Worker, resolver and view-model suites use Node's native APIs; component
// suites opt into jsdom per file.
export default defineDaoyuanVitestConfig({
  plugins: [react()],
  ssr: { noExternal: ['nuqs'] },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    setupFiles: ['./vitest.setup.ts'],
  },
}, { heavy: true });
