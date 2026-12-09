import type { WorkshopTavernWriteResult } from '../adapters';
import {
  WorkshopTavernAdapterError,
  WorkshopTavernMutationConflictError,
} from '../adapters';
import { withHostWriteDeadline } from '../host-operations/deadline';
import type { HostOperationScope } from '../host-operations/scope';

import type { ApplyWriteRecord, ApplyWriteTarget } from './failure-diagnostic';

/**
 * The host writes of one mutation, in order. Each write first rechecks that
 * its action is still current. A writer that awaits native reads or setup
 * checks again immediately before submitting. The caller's deadline fences
 * that first submission while an already submitted write can still settle.
 * `mutated` turns true once anything may have been written, so a later
 * failure is a partial apply. A write still pending at its deadline stays in
 * `pendingWrite`; the failure stops the remaining plan, but the writer is not
 * released while that host call can still take effect. The deadlines and the
 * elapsed times run on `timers`, the clock of the mutation's operation.
 */
export function createApplyWriter(isCurrent: () => boolean, timers: HostOperationScope['timers']) {
  const state: {
    mutated: boolean;
    pendingWrite: Promise<void> | undefined;
    readonly writes: ApplyWriteRecord[];
  } = { mutated: false, pendingWrite: undefined, writes: [] };
  const assertCanSubmit = () => {
    if (!isCurrent()) throw new TypeError('Controller session was invalidated');
    if (state.pendingWrite !== undefined) throw new TypeError('Host write deadline expired before submission');
  };
  const write = async (
    target: ApplyWriteTarget,
    operation: (assertCanSubmit: () => void) => Promise<WorkshopTavernWriteResult>,
  ): Promise<void> => {
    assertCanSubmit();
    const startedAt = timers.now();
    const record = (outcome: ApplyWriteRecord['outcome']) => {
      state.writes.push({ target, outcome, elapsedMs: Math.round(timers.now() - startedAt) });
    };
    try {
      const result = await withHostWriteDeadline({
        writeTarget: target,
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
