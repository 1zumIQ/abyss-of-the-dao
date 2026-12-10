import { systemTimers, type TimerPort } from '@daoyuan/effect-kit/timer-port';

import {
  HOST_READ_TIMEOUT_MS,
  HOST_WRITE_TIMEOUT_MS,
  WorkshopTavernHostError,
  readAbortReason,
} from './errors';
import type { HostOperationScope } from './scope';

export type HostDeadline = Readonly<{
  hostOperation: string;
  timeoutMs?: number;
  /** Kept on the local error for the console; reports never carry names. */
  worldbookName?: string;
  /** The owned requests still open, pending first, for the failure's evidence. */
  describeRequests?: () => unknown;
}>;

function elapsedSince(timers: TimerPort, startedAt: number): number {
  return Math.round(timers.now() - startedAt);
}

function describeRequests(deadline: HostDeadline): Readonly<{ reads?: unknown }> {
  try {
    const reads = deadline.describeRequests?.();
    return reads === undefined ? {} : { reads };
  } catch {
    // Diagnostics cannot replace the failure itself.
    return {};
  }
}

/** Every read failure names its operation, so the page and the report can say which read it was. */
function readFacts(deadline: HostDeadline): Readonly<Record<string, unknown>> {
  return {
    hostOperation: deadline.hostOperation,
    ...(deadline.worldbookName === undefined ? {} : { worldbookName: deadline.worldbookName }),
  };
}

/** A `host-operation-timeout` that names its timing, including how late the timer fired. */
function createHostTimeoutError(
  timers: TimerPort,
  message: string,
  timeoutMs: number,
  startedAt: number,
  facts: Readonly<Record<string, unknown>> = {},
): WorkshopTavernHostError {
  const elapsedMs = elapsedSince(timers, startedAt);
  return Object.assign(new WorkshopTavernHostError('host-operation-timeout', message), {
    ...facts,
    timeoutMs,
    elapsedMs,
    // A blocked main thread delays this timer. Small lateness means the page
    // was responsive at the deadline, so the stall is elsewhere.
    timerLagMs: Math.max(0, elapsedMs - timeoutMs),
  });
}

/**
 * Names the read, its timing and owned requests on a failure that settled
 * before the deadline, as the timeout does, without replacing the error whose
 * identity and cause classify it.
 */
function annotateSettledRead(
  error: unknown,
  deadline: HostDeadline,
  timers: TimerPort,
  startedAt: number,
): void {
  try {
    if (
      typeof error !== 'object'
      || error === null
      || Object.hasOwn(error, 'hostOperation')
      || !Object.isExtensible(error)
    ) return;
    for (const [key, value] of Object.entries({
      ...readFacts(deadline),
      hostPhase: 'settled-with-error',
      ...(deadline.timeoutMs === undefined ? {} : { deadlineMs: deadline.timeoutMs }),
      elapsedMs: elapsedSince(timers, startedAt),
      ...describeRequests(deadline),
    })) {
      Object.defineProperty(error, key, { value, enumerable: true, configurable: true });
    }
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- A frozen or exotic host error refuses the annotation; it is rethrown unchanged and still classifies the failure.
  } catch {
    // A frozen or exotic host error keeps its original shape.
  }
}

/**
 * Runs one host read in a child of `scope`. The read is aborted when its
 * deadline expires or `scope` ends, so no later stage of it can start.
 * Aborting stops client transfer and parsing; it does not prove that
 * SillyTavern stopped work its handler had already started.
 */
export function withHostReadDeadline<T>(
  scope: HostOperationScope,
  deadline: HostDeadline,
  read: (signal: AbortSignal) => PromiseLike<T> | T,
): Promise<T> {
  return runScopedHostRead(scope, { ...deadline, timeoutMs: deadline.timeoutMs ?? HOST_READ_TIMEOUT_MS },
    (call) => read(call.signal));
}

/** A host call that ends with its owner, with a timer only when the caller specifies one. */
export async function runScopedHostRead<T>(
  scope: HostOperationScope,
  deadline: HostDeadline,
  read: (call: HostOperationScope) => PromiseLike<T> | T,
): Promise<T> {
  const { timeoutMs } = deadline;
  const { timers } = scope;
  const startedAt = timers.now();
  const call = scope.child(deadline.hostOperation);
  let stop: (() => void) | undefined;
  try {
    call.throwIfEnded();
    if (timeoutMs !== undefined) {
      const timer = timers.setTimeout(() => {
        call.end(createHostTimeoutError(
          timers,
          `SillyTavern ${deadline.hostOperation} timed out after ${timeoutMs} ms`,
          timeoutMs,
          startedAt,
          { ...readFacts(deadline), ...describeRequests(deadline) },
        ));
      }, timeoutMs);
      call.defer(() => { timers.clearTimeout(timer); });
    }
    const stopped = new Promise<never>((_resolve, reject) => {
      stop = () => reject(readAbortReason(call.signal));
      call.signal.addEventListener('abort', stop, { once: true });
    });
    return await Promise.race([stopped, Promise.resolve(read(call))]);
  } catch (error) {
    // An ended call's reason is its timeout or its owner's ending.
    if (!call.ended) annotateSettledRead(error, deadline, timers, startedAt);
    throw error;
  } finally {
    if (stop !== undefined) call.signal.removeEventListener('abort', stop);
    call.end('completed');
  }
}

/**
 * Polls host state that changes without an event until `probe` returns a
 * value. The wait is a read: it ends at its deadline or with `scope`, and
 * its timer is released either way. A throwing probe ends the wait.
 */
export function waitForHostState<T>(
  scope: HostOperationScope,
  deadline: HostDeadline & Readonly<{ intervalMs?: number }>,
  probe: () => T | undefined,
): Promise<T> {
  const intervalMs = deadline.intervalMs ?? 100;
  const { timers } = scope;
  return withHostReadDeadline(scope, deadline, async (signal) => {
    for (;;) {
      if (signal.aborted) throw readAbortReason(signal);
      const value = probe();
      if (value !== undefined) return value;
      await new Promise<void>((resolve, reject) => {
        const stop = () => {
          timers.clearTimeout(timer);
          reject(readAbortReason(signal));
        };
        const timer = timers.setTimeout(() => {
          signal.removeEventListener('abort', stop);
          resolve();
        }, intervalMs);
        signal.addEventListener('abort', stop, { once: true });
      });
    }
  });
}

export type HostWriteDeadline = Readonly<{
  /** The write's target, such as `managed-worldbook`. */
  writeTarget: string;
  timeoutMs?: number;
  /** Receives a write still pending at the deadline, so its caller can keep fencing it. */
  onAbandoned?: (pending: Promise<unknown>) => void;
  /** The deadline's clock; tests pass virtual timers. Defaults to the system's. */
  timers?: TimerPort;
}>;

/**
 * Bounds a caller's wait for a write. The write never receives a signal and
 * is never aborted, so an expired wait cannot cancel a write that may still
 * take effect; a timeout only means its outcome is unknown. A write is not a
 * host read, so its failures do not name a read operation.
 */
export async function withHostWriteDeadline<T>(
  deadline: HostWriteDeadline,
  write: () => PromiseLike<T> | T,
): Promise<T> {
  const timeoutMs = deadline.timeoutMs ?? HOST_WRITE_TIMEOUT_MS;
  const timers = deadline.timers ?? systemTimers;
  const startedAt = timers.now();
  let timer: unknown;
  const pending = Promise.resolve().then(() => write());
  try {
    return await Promise.race([
      pending,
      new Promise<never>((_resolve, reject) => {
        timer = timers.setTimeout(() => {
          reject(createHostTimeoutError(
            timers,
            `SillyTavern ${deadline.writeTarget} write was not confirmed after ${timeoutMs} ms`,
            timeoutMs,
            startedAt,
            { writeTarget: deadline.writeTarget },
          ));
          // Runs before the caller observes the rejection, so its fence holds.
          try {
            // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- The caller already receives the timeout as this write's failure; the fence only waits for the abandoned write to settle.
            deadline.onAbandoned?.(pending.catch(() => undefined));
            // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- A fence callback only records the pending write; the bounded wait must still end at its deadline.
          } catch {
            // The bounded wait still ends.
          }
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) timers.clearTimeout(timer);
  }
}
