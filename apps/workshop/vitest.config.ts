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
        replacement: fileURLToPath(import.meta.resolve('@daoyuan/agent-runtime/testing/cloudflare-workflows')),
      },
      {
        find: /^(?:agents|@cloudflare\/think(?:\/workflows)?)$/u,
        replacement: fileURLToPath(import.meta.resolve('@daoyuan/agent-runtime/testing/agents-sdk')),
      },
    ],
  },
  ssr: {
    // The Response Store adapter loads vinext's request and response stages,
    // which cache tests replace; Wiki inlines it for the same reason.
    noExternal: ['next-intl', 'nuqs', '@vinext/cloudflare'],
  },
  test: {
    environment: 'node',
    include: [
      'src/**/*.test.ts',
      'src/**/*.test.tsx',
      'tooling/**/*.test.ts',
      'tooling/**/*.test.tsx',
    ],
    exclude: ['**/*.workers.test.ts'],
    // Every Workshop entry installs a reporter, so tests run with the capturing one.
    setupFiles: ['./tooling/testing/setup/vitest-setup.ts', '@daoyuan/workshop-observability/testing/vitest-setup'],
  },
}, {
  heavy: true,
  probes: [
    'src/platform/providers/cloudflare/attempt-agents.workerd.test.ts',
    'src/platform/validation/finalization-memory.test.ts',
    'tooling/environment/cloud-worker-proxy.test.ts',
  ],
});
