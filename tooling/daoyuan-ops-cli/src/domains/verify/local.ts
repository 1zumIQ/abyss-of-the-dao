import { runCommand } from '@daoyuan/cli/command';

import { defineOperation } from '../../kernel/operation';
import { verifyLocalContract } from './contract';

/** The repository gate's own output goes to the run log; the envelope reports only the outcome. */
export default defineOperation(verifyLocalContract, async (_input, context) => {
  // Child workspaces resolve their own tsconfig paths, not this worker's.
  const { TSX_TSCONFIG_PATH: _workerTsconfig, ...environment } = context.environment;
  await context.steps.run('verify-local', () => runCommand('pnpm', ['verify:local'], {
    cwd: context.repositoryRoot,
    environment,
  }));
  return { status: 'passed' };
});
