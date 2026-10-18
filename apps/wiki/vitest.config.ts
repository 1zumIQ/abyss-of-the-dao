import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { configDefaults, defineConfig } from 'vitest/config';

const fromProjectRoot = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const serverOnlyMarkerPath = fileURLToPath(
  import.meta.resolve('@daoyuan/config/testing/server-only'),
);

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      {
        find: /^@\//u,
        replacement: fromProjectRoot('./src/'),
      },
      {
        find: /^#publishing\/agent-friendly$/u,
        replacement: fromProjectRoot('./src/modules/catalog/publishing/config/agent-friendly.cjs'),
      },
      {
        find: /^#test\/global-css$/u,
        replacement: fromProjectRoot('./src/shared/testing/global-css.ts'),
      },
      {
        find: /^.+\.png\?inline$/u,
        replacement: fromProjectRoot('./src/shared/testing/png-inline-data-url.ts'),
      },
      {
        find: /^.+\.woff\?inline$/u,
        replacement: fromProjectRoot('./src/shared/testing/font-inline-bytes.ts'),
      },
      {
        find: /^server-only$/u,
        replacement: serverOnlyMarkerPath,
      },
    ],
    tsconfigPaths: true,
  },
  ssr: {
    noExternal: ['nuqs'],
  },
  test: {
    clearMocks: true,
    environment: 'jsdom',
    exclude: [
      ...configDefaults.exclude,
      'scratch/**',
      '.worktrees/**',
    ],
    globals: false,
    include: [
      'src/**/*.test.{ts,tsx}',
      'tooling/**/*.test.{ts,tsx}',
    ],
    setupFiles: ['@daoyuan/config/testing/vitest-setup'],
  },
});
