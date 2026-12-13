import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';

import type { OperationContext, OperationReference } from '@daoyuan/cli/operation';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

/**
 * Runs `effect` as one named step of the operation's recorder. The effect runs
 * in the caller's fiber, on its clock and under its interruption; the
 * recorder's Promise only observes the outcome. A failure is recorded with its
 * outcome status and fails the step as raised, so a composite stops at its
 * first failed step. An interrupted step is recorded as failed.
 */
export function step<A, E>(
  context: Pick<OperationContext, 'steps'>,
  name: string,
  effect: Effect.Effect<A, E>,
  options?: Readonly<{ debug?: OperationReference }>,
): Effect.Effect<A, unknown> {
  return Effect.gen(function* () {
    const started = yield* Deferred.make<void>();
    const outcome = yield* Deferred.make<A, E>();
    const recording = yield* Effect.forkChild(portStep(() => context.steps.run(name, () => {
      Deferred.doneUnsafe(started, Exit.void);
      return runPromise(Deferred.await(outcome));
    }, options)), { startImmediately: true });
    // A recorder that fails before it starts the step (its report could not be sent) ends it.
    const begun = yield* Effect.raceFirst(
      Deferred.await(started).pipe(Effect.as(true)),
      Fiber.await(recording).pipe(Effect.as(false)),
    );
    if (begun) yield* Effect.exit(Effect.onExit(effect, (exit) => Deferred.done(outcome, exit)));
    return yield* Fiber.join(recording);
  });
}
