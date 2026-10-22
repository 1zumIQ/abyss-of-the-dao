import { fileURLToPath } from 'node:url';
import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

const workspaceRoot = fileURLToPath(new URL('./', import.meta.url));
const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));

// Boundary assertions intentionally inspect repository-level contracts.
// Preserve their established cwd while keeping Vitest discovery scoped here.
process.chdir(repositoryRoot);

export default defineDaoyuanVitestConfig({
  root: workspaceRoot,
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
