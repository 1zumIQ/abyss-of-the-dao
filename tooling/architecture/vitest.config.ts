import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const workspaceRoot = fileURLToPath(new URL('./', import.meta.url));
const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));

// Architecture assertions intentionally inspect repository-level contracts.
// Preserve their established cwd while keeping Vitest discovery scoped here.
process.chdir(repositoryRoot);

export default defineConfig({
  root: workspaceRoot,
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    globals: false,
    clearMocks: true,
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
