import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const workspaceRoot = fileURLToPath(new URL('./', import.meta.url));

export default defineConfig({
  root: workspaceRoot,
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    globals: false,
    clearMocks: true,
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
