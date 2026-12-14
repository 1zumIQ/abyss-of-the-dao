import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// Group patterns are Node globs, which match a literal bracket by class.
const locale = 'src/app/workshop/[[]locale]';
const api = 'src/app/workshop/api';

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
  // By the application module under test. Suites that read files or start
  // processes, and the operator tooling, stay in `unit`. After a change here,
  // run `pnpm -s write:test-groups`.
  groups: {
    root: new URL('./', import.meta.url),
    suites: {
      administration: [
        `${api}/admin/**`,
        `${locale}/(site)/(private)/admin/**`,
        `!${locale}/(site)/(private)/admin/admin-document-security.test.ts`,
      ],
      api: [`${api}/_lib/**`],
      authoring: [
        `${api}/assets/**`,
        `${api}/authoring/**`,
        `${api}/configurations/**`,
        `${api}/drafts/**`,
        `${api}/validation/**`,
        `${api}/validation-runs/**`,
      ],
      pages: [
        `${locale}/**`,
        `!${locale}/(site)/(private)/admin/**`,
        `!${locale}/(embed)/embed/embed-document-security.test.ts`,
        'src/app/workshop/_lib/**',
        'src/app/global-error.test.tsx',
      ],
      platform: [
        'src/platform/**',
        '!src/platform/registry/**',
        '!src/platform/script-review/**',
        '!src/platform/providers/cloudflare/queue-topology.test.ts',
        '!src/platform/publication/publication-persistence.integration.test.ts',
        `${api}/auth/**`,
        `${api}/healthz/**`,
        `${api}/internal/**`,
        `${api}/operator/**`,
      ],
      registry: [
        `${api}/readyz/**`,
        `${api}/registry/**`,
        'src/app/workshop-static/**',
        'src/platform/registry/**',
      ],
      review: [`${api}/review/**`, 'src/platform/script-review/**'],
    },
  },
});
