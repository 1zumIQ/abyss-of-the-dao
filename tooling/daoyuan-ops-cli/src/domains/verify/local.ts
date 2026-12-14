import { runCommand } from '@daoyuan/cli/command';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../kernel/operation';
import { verifyLocalContract } from './contract';
import { step } from '../../kernel/step';

/** The repository gate's own output goes to the run log; the envelope reports only the outcome. */
export default defineOperation(verifyLocalContract, Effect.fn('ops-cli.verify.local')(function* (_input, context) {
  // Child workspaces resolve their own tsconfig paths, not this worker's.
  const { TSX_TSCONFIG_PATH: _workerTsconfig, ...environment } = context.environment;
  yield* step(context, 'verify-local', portStep(() => runCommand('pnpm', ['verify:local'], {
    cwd: context.repositoryRoot,
    environment,
  })));
  return { status: 'passed' };
}));
