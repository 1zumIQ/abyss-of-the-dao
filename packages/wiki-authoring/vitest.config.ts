import { fileURLToPath } from 'node:url';

import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

export default defineDaoyuanVitestConfig({
  resolve: {
    alias: [{
      // The Agents SDK needs the Workers runtime; its shells make the WikiSummaryAgent constructible.
      find: /^(?:agents|@cloudflare\/think(?:\/workflows)?)$/u,
      replacement: fileURLToPath(import.meta.resolve('@daoyuan/agent-runtime/testing/agents-sdk')),
    }],
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
