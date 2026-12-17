import { fileURLToPath } from 'node:url';

import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

export default defineDaoyuanVitestConfig({
  resolve: {
    alias: [{
      // The Agents SDK needs the Workers runtime; its shells make attempt Agents constructible.
      find: /^(?:agents|@cloudflare\/think(?:\/workflows)?)$/u,
      replacement: fileURLToPath(new URL('./testing/agents-sdk.ts', import.meta.url)),
    }],
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
}, {
  probes: ['src/model-access.workerd.test.ts', 'src/prompt-deadline.workerd.test.ts', 'src/think-submission.workerd.test.ts'],
});
