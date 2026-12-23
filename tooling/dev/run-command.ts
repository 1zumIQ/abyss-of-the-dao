import * as Effect from 'effect/Effect';

import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { readFailureKind } from '@daoyuan/effect-kit/failure-run';
import { runPromise } from '@daoyuan/effect-kit/run';

/**
 * Runs a development launcher as this process's command. A failure ends it
 * with exit code 1: a refusal prints its message, a bug its stack.
 */
export function runDevelopmentCommand(main: Effect.Effect<void, unknown>): Promise<void> {
  return runPromise(failWithRecordedDefects(main).pipe(
    Effect.catch((error) => Effect.sync(() => {
      console.error(error instanceof Error && readFailureKind(error) !== 'defect' ? error.message : error);
      process.exitCode = 1;
    })),
  ));
}
