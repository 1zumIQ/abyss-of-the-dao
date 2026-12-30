import * as Effect from 'effect/Effect';

import type { WorkshopTavernApplyWrite as ApplyWriteRecord } from '@daoyuan/domain/tavern';
import { liveRunner, type EffectRunner } from '@daoyuan/effect-kit/run';

import type { WorkshopTavernWriteResult } from '../adapters';
import {
  WorkshopTavernAdapterError,
  WorkshopTavernMutationConflictError,
} from '../adapters';
import { withHostWriteDeadline } from '../host-operations/deadline';
import { HOST_WRITE_TIMEOUT_MS } from '../host-operations/errors';
import type { HostOperationScope } from '../host-operations/scope';
import { hostCall, kernelTask } from '../shared/host-effect';

/**
 * The host writes of one mutation, in order. Each write first rechecks that
 * its action is still current. A writer that awaits native reads or setup
 * checks again immediately before submitting. That check reads the write's
 * monotonic budget, not only its timer: a blocked page can run the
 * submission before the expired timer's callback, and nothing may be
 * submitted after the deadline. `mutated` turns true once anything may have
 * been written, so a later failure is a partial apply. A write still pending
 * at its deadline stays in `pendingWrite`; the failure stops the remaining
 * plan, but the writer is not released while that host call can still take
 * effect. The deadlines and the elapsed times run on `timers`, the clock of
 * the mutation's operation; `runner` runs each write's Effect.
 */
export function createApplyWriter(
  isCurrent: () => boolean,
  timers: HostOperationScope['timers'],
  runner: EffectRunner = liveRunner,
) {
  const state: {
    mutated: boolean;
    pendingWrite: Promise<unknown> | undefined;
    readonly writes: ApplyWriteRecord[];
  } = { mutated: false, pendingWrite: undefined, writes: [] };
  let deadline = Number.POSITIVE_INFINITY;
  const assertCanSubmit = () => {
    if (!isCurrent()) throw new TypeError('Controller session was invalidated');
    if (state.pendingWrite !== undefined || timers.now() >= deadline) {
      throw new TypeError('Host write deadline expired before submission');
    }
  };
  const write = (
    target: ApplyWriteRecord['target'],
    operation: (assertCanSubmit: () => void) => Effect.Effect<WorkshopTavernWriteResult, unknown>,
  ): Effect.Effect<void, unknown> => Effect.suspend(() => {
    const startedAt = timers.now();
    deadline = startedAt + HOST_WRITE_TIMEOUT_MS;
    const record = (outcome: ApplyWriteRecord['outcome']) => {
      state.writes.push({ target, outcome, elapsedMs: Math.round(timers.now() - startedAt) });
    };
    // The kernel's deadline ends this wait, never the write: a write still
    // running then is what `pendingWrite` holds until it settles.
    const submitted = hostCall(() => withHostWriteDeadline({
      writeTarget: target,
      timeoutMs: HOST_WRITE_TIMEOUT_MS,
      timers,
      onAbandoned: (pending) => { state.pendingWrite = pending; },
    }, kernelTask(runner, Effect.suspend(() => operation(assertCanSubmit))))).pipe(
      Effect.tap((result) => Effect.sync(() => {
        state.mutated = true;
        record(result === 'submitted' ? 'unknown' : 'confirmed');
      })),
      Effect.tapError((error) => Effect.sync(() => {
        if (error instanceof WorkshopTavernMutationConflictError) {
          record('conflict-not-applied');
        } else if (error instanceof WorkshopTavernAdapterError && error.submission === 'not-submitted') {
          record('not-submitted');
        } else {
          // A timeout or lost response does not prove that nothing was written.
          state.mutated = true;
          record('unknown');
        }
      })),
    );
    return Effect.try({ try: assertCanSubmit, catch: (error) => error }).pipe(
      Effect.andThen(submitted),
      Effect.asVoid,
    );
  });
  /** Called after the durable comparison matches the complete target. */
  const confirmSubmitted = () => {
    state.writes.forEach((entry, index) => {
      if (entry.outcome === 'unknown') state.writes[index] = { ...entry, outcome: 'confirmed' };
    });
  };
  return { state, write, confirmSubmitted };
}
