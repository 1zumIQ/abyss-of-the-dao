import type { WorkshopTavernWriteResult } from '../adapters';
import {
  WorkshopTavernAdapterError,
  WorkshopTavernMutationConflictError,
} from '../adapters';
import { withHostWriteDeadline } from '../host-operations/deadline';
import { HOST_WRITE_TIMEOUT_MS } from '../host-operations/errors';
import type { HostOperationScope } from '../host-operations/scope';

import type { ApplyWriteRecord, ApplyWriteTarget } from './failure-diagnostic';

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
 * the mutation's operation.
 */
export function createApplyWriter(isCurrent: () => boolean, timers: HostOperationScope['timers']) {
  const state: {
    mutated: boolean;
    pendingWrite: Promise<void> | undefined;
    readonly writes: ApplyWriteRecord[];
  } = { mutated: false, pendingWrite: undefined, writes: [] };
  let deadline = Number.POSITIVE_INFINITY;
  const assertCanSubmit = () => {
    if (!isCurrent()) throw new TypeError('Controller session was invalidated');
    if (state.pendingWrite !== undefined || timers.now() >= deadline) {
      throw new TypeError('Host write deadline expired before submission');
    }
  };
  const write = async (
    target: ApplyWriteTarget,
    operation: (assertCanSubmit: () => void) => Promise<WorkshopTavernWriteResult>,
  ): Promise<void> => {
    const startedAt = timers.now();
    deadline = startedAt + HOST_WRITE_TIMEOUT_MS;
    assertCanSubmit();
    const record = (outcome: ApplyWriteRecord['outcome']) => {
      state.writes.push({ target, outcome, elapsedMs: Math.round(timers.now() - startedAt) });
    };
    try {
      const result = await withHostWriteDeadline({
        writeTarget: target,
        timeoutMs: HOST_WRITE_TIMEOUT_MS,
        timers,
        onAbandoned: (pending) => { state.pendingWrite = pending.then(() => undefined); },
      }, () => operation(assertCanSubmit));
      state.mutated = true;
      record(result === 'submitted' ? 'unknown' : 'confirmed');
    } catch (error) {
      if (error instanceof WorkshopTavernMutationConflictError) {
        record('conflict-not-applied');
      } else if (error instanceof WorkshopTavernAdapterError && error.submission === 'not-submitted') {
        record('not-submitted');
      } else {
        // A timeout or lost response does not prove that nothing was written.
        state.mutated = true;
        record('unknown');
      }
      throw error;
    }
  };
  /** Called after the durable comparison matches the complete target. */
  const confirmSubmitted = () => {
    state.writes.forEach((entry, index) => {
      if (entry.outcome === 'unknown') state.writes[index] = { ...entry, outcome: 'confirmed' };
    });
  };
  return { state, write, confirmSubmitted };
}
