import { spawnSync } from 'node:child_process';

import { blocked, defineOperation, defineOperationContract } from '@daoyuan/cli/operation';
import { z } from 'zod';

/** Operation behaviors the supervisor must contain, selected by `--mode`. */
export const fixtureContract = defineOperationContract({
  id: 'test.fixture',
  summary: 'Supervisor fixture',
  input: z.strictObject({
    mode: z.enum(['noisy', 'blocked', 'exit', 'hang', 'exit-code', 'composite']),
    secretValue: z.string().optional(),
  }),
  mutating: false,
  runtime: { workspace: 'tooling/daoyuan-ops-cli', module: 'src/kernel/testing/fixture-operation.ts' },
  timeoutMs: 500,
});

export default defineOperation(fixtureContract, async (input, context) => {
  switch (input.mode) {
    case 'noisy':
      console.log('console noise Bearer secret-token-value');
      process.stdout.write('raw stdout noise\n');
      spawnSync('echo', ['inherited child noise'], { stdio: 'inherit' });
      return { status: 'passed', data: { workspace: context.workspaceRoot } };
    case 'blocked':
      throw blocked('Provider login is missing', { missing: ['CLOUDFLARE_API_TOKEN'] });
    case 'exit':
      process.exit(7);
    case 'hang':
      await new Promise(() => setInterval(() => undefined, 1_000));
      return { status: 'passed' };
    case 'exit-code':
      process.exitCode = 4;
      return { status: 'passed' };
    case 'composite':
      await context.steps.run('first', async () => undefined);
      await context.steps.run('second', async () => {
        throw new Error('second step broke');
      }, { debug: { operation: 'test.fixture', input: { mode: 'blocked' } } });
      return { status: 'passed' };
  }
});
