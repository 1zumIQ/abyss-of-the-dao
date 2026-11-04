import { runCommand } from '@daoyuan/cli/command';

import { defineOperation } from '../../kernel/operation';
import { verifyLocalContract } from './contract';

/** The repository gate's own output goes to the run log; the envelope reports only the outcome. */
export default defineOperation(verifyLocalContract, async (_input, context) => {
  await context.steps.run('verify-local', () => runCommand('pnpm', ['verify:local'], {
    cwd: context.repositoryRoot,
    environment: { ...context.environment },
  }));
  return { status: 'passed' };
});
