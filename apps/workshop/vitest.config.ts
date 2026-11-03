import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// PGlite integration work is CPU-bound, so the pool shares the worker budget.
export default defineDaoyuanVitestConfig({
  plugins: [react()],
  resolve: {
    tsconfigPaths: true,
    alias: [
      {
        find: /^@\//u,
        replacement: fileURLToPath(new URL('./src/', import.meta.url)),
      },
      // Provider imports resolve to the Cloudflare leaves; Node tests replace
      // only the Workers runtime modules those leaves import.
      {
        find: /^cloudflare:workers$/u,
        replacement: fileURLToPath(
          new URL('./tooling/testing/cloudflare-workers-stub.ts', import.meta.url),
        ),
      },
      {
        find: /^cloudflare:workflows$/u,
        replacement: fileURLToPath(
          new URL('./tooling/testing/cloudflare-workflows-stub.ts', import.meta.url),
        ),
      },
      {
        find: /^(?:agents|@cloudflare\/think(?:\/workflows)?)$/u,
        replacement: fileURLToPath(
          new URL('./tooling/testing/cloudflare-agents-stub.ts', import.meta.url),
        ),
      },
    ],
  },
  ssr: {
    noExternal: ['next-intl', 'nuqs'],
  },
  test: {
    environment: 'node',
    include: [
      'src/**/*.test.ts',
      'src/**/*.test.tsx',
      'tooling/**/*.test.ts',
      'tooling/**/*.test.tsx',
    ],
    exclude: ['**/*.workflow.integration.test.ts', '**/*.workers.test.ts'],
    setupFiles: ['./tooling/testing/setup/vitest-setup.ts'],
  },
}, { heavy: true });
