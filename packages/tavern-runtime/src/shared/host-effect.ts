/**
 * How Effect-owned Tavern runtime code enters the Promise-based host: the
 * Tavern page's functions, the Effect-free host-operations kernel and the
 * owner bridge, whose ABI other bundles call. Each enters once, here.
 */
import * as Effect from 'effect/Effect';

import { untilAborted as untilSignalAborts } from '@daoyuan/effect-kit/dom';
import { runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';

import { readAbortReason } from '../host-operations/errors';

/**
 * Makes what an operation throws its failure. The host helpers it calls
 * refuse expected states by throwing (mutation conflicts,
 * `WorkshopTavernHostError`, schema errors), and the callers that classify
 * them, across bundles, match by shape, so a refusal must reach
 * `Effect.catch*` and the Promise boundary unchanged rather than as a defect.
 * Apply it to the steps that run such helpers, not to a whole pipeline that
 * ends in a fallback: a throw of the code around them (ranking, snapshot
 * construction) is a bug, which must stay a defect so the boundary reports it
 * instead of a fallback hiding it. A parse with a known refusal enters as
 * `Effect.try`.
 */
export function thrownAsFailure<A, E, R>(self: Effect.Effect<A, E, R>): Effect.Effect<A, unknown, R> {
  // oxlint-disable-next-line daoyuan-errors/no-defect-as-failure -- the host helpers this wraps refuse expected states by throwing.
  return Effect.catchDefect(self, (thrown) => Effect.fail(thrown));
}

/**
 * An Effect as the Promise callback an Effect-free kernel function takes
 * (`withHostReadDeadline`, `withHostWriteDeadline`, `runHostOperation`).
 * A signal the kernel passes interrupts it.
 */
export function kernelTask<A>(
  runner: EffectRunner,
  task: Effect.Effect<A, unknown>,
): (signal?: AbortSignal) => Promise<A> {
  return (signal) => runPromise(task, signal === undefined ? { runner } : { signal, runner });
}

/**
 * A host call as an Effect. Its failure stays as raised: the kernel already
 * classifies host failures (`WorkshopTavernHostError`, mutation conflicts and
 * endings), and bundles built separately match them by shape, so no wrapper
 * may hide them. Interrupting the Effect aborts `signal`; a host call that
 * takes no signal keeps running, unobserved.
 */
export function hostCall<A>(call: (signal: AbortSignal) => PromiseLike<A> | A): Effect.Effect<A, unknown> {
  return Effect.tryPromise({ try: async (signal) => call(signal), catch: (cause) => cause });
}

/**
 * Runs `effect` until a caller's optional `signal` aborts, which fails with
 * its reason as the owner bridge reports a caller's cancellation. The signal
 * may belong to another bundle's realm, so only its shape is used.
 */
export function untilAborted<A, E>(
  effect: Effect.Effect<A, E>,
  signal: AbortSignal | undefined,
): Effect.Effect<A, E | Error> {
  return untilSignalAborts(effect, signal, readAbortReason);
}
