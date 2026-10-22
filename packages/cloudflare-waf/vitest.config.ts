import { fileURLToPath } from 'node:url';

import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

const workspaceRoot = fileURLToPath(new URL('./', import.meta.url));

export default defineDaoyuanVitestConfig({
  root: workspaceRoot,
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
