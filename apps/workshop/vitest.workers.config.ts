import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';
import type { Plugin } from 'vitest/config';

const workflowStepServiceDouble = fileURLToPath(
  new URL('./tooling/testing/workflow-step-service.ts', import.meta.url),
);
const vinextFetchHandlerStub = fileURLToPath(
  new URL('./tooling/testing/vinext-fetch-handler-stub.ts', import.meta.url),
);
const scheduledMaintenanceStub = fileURLToPath(
  new URL('./tooling/testing/scheduled-maintenance-stub.ts', import.meta.url),
);
const cloudflareWorkersStub = fileURLToPath(
  new URL('./tooling/testing/cloudflare-workers-stub.ts', import.meta.url),
);
const cloudflareWorkflowsStub = fileURLToPath(import.meta.resolve('@daoyuan/agent-runtime/testing/cloudflare-workflows'));
const cloudflareAgentsStub = fileURLToPath(import.meta.resolve('@daoyuan/agent-runtime/testing/agents-sdk'));
const workshopSource = fileURLToPath(new URL('./src', import.meta.url));

// The Workflow entrypoints reach their step services through their App
// compositions. Intercept the resolved module paths so the real
// database-backed services never enter the Workers test bundle.
const stepServiceDoubles: readonly (readonly [string, string])[] = [
  [
    join(workshopSource, 'platform/publication/workflow-step-service.ts'),
    workflowStepServiceDouble,
  ],
  [
    join(workshopSource, 'platform/validation/workflow-step-service.ts'),
    workflowStepServiceDouble,
  ],
];

function workflowStepServiceDoublesPlugin(): Plugin {
  return {
    name: 'workshop:workflow-step-service-doubles',
    enforce: 'pre',
    resolveId(source) {
      for (const [realModule, double] of stepServiceDoubles) {
        // The `@` alias has already expanded App specifiers to extensionless
        // absolute paths when this hook runs.
        if (source === realModule || `${source}.ts` === realModule) return double;
        const aliased = source.replace(/^@\/(?=(?:modules|platform)\/)/u, '');
        if (
          aliased.length !== source.length
          && join(workshopSource, `${aliased}.ts`) === realModule
        ) {
          return double;
        }
      }
      return null;
    },
  };
}

export default defineDaoyuanVitestConfig({
  // Miniflare can bind Workflows, but its WorkflowEntrypoint constructor
  // rejects synthetic ExecutionContext values. Exercise the real entrypoint
  // classes in Node with only the Cloudflare and Agents base modules replaced; the
  // hand-driven WorkflowStep still proves step names, retry limits/delays,
  // and fatal error mapping without sleeping.
  plugins: [workflowStepServiceDoublesPlugin()],
  ssr: { noExternal: ['next-intl'] },
  resolve: {
    alias: [
      {
        find: '#monitoring/tracing-provider',
        replacement: fileURLToPath(new URL('../../packages/monitoring/src/tracing/cloudflare.ts', import.meta.url)),
      },
      {
        find: /^cloudflare:workers$/u,
        replacement: cloudflareWorkersStub,
      },
      {
        find: /^cloudflare:workflows$/u,
        replacement: cloudflareWorkflowsStub,
      },
      {
        // The Agent and Workflow bases need Durable Objects.
        find: /^(?:agents|@cloudflare\/think(?:\/workflows)?)$/u,
        replacement: cloudflareAgentsStub,
      },
      {
        // The vinext fetch handler resolves a virtual build-time module that
        // only exists inside the vinext Vite plugin pipeline.
        find: /^vinext\/server\/fetch-handler$/u,
        replacement: vinextFetchHandlerStub,
      },
      {
        find: /^@\/app\/workshop\/api\/internal\/maintenance\/_lib\/scheduled-maintenance$/u,
        replacement: scheduledMaintenanceStub,
      },
      {
        find: '@',
        replacement: workshopSource,
      },
    ],
  },
  test: {
    // Reuse the entrypoint dependencies while isolating each file in a VM.
    pool: 'vmThreads',
    vmMemoryLimit: '256MiB',
    environment: 'node',
    include: ['src/**/*.workers.test.ts'],
    // Every Workshop entry installs a reporter, so tests run with the capturing one.
    setupFiles: ['@daoyuan/workshop-observability/testing/vitest-setup'],
  },
}, { heavy: true });
