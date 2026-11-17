import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// Attempt repositories run against migrated PGlite databases, so the pool
// shares the worker budget; the report panel suites opt into jsdom per file.
export default defineDaoyuanVitestConfig({
  plugins: [react()],
  resolve: {
    alias: [{
      // The Agents SDK needs the Workers runtime; its shells make the review Agent constructible.
      find: /^(?:agents|@cloudflare\/think(?:\/workflows)?)$/u,
      replacement: fileURLToPath(import.meta.resolve('@daoyuan/agent-runtime/testing/agents-sdk')),
    }, {
      // The gateway classifier fails what the gateway already retried as final.
      find: /^cloudflare:workflows$/u,
      replacement: fileURLToPath(import.meta.resolve('@daoyuan/agent-runtime/testing/cloudflare-workflows')),
    }],
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
  },
}, { heavy: true });
