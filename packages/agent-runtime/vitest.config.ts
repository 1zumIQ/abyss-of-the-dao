import { agentsSdkAlias, defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

export default defineDaoyuanVitestConfig({
  resolve: { alias: [agentsSdkAlias(import.meta.resolve('@daoyuan/agent-runtime/testing/agents-sdk'))] },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
}, {
  probes: ['src/model-access.workerd.test.ts', 'src/prompt-deadline.workerd.test.ts', 'src/think-submission.workerd.test.ts'],
});
