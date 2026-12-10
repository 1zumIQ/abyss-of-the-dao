import { readAbortReason } from './errors';
import type { HostOperationScope } from './scope';

export type HostEventListener = (...args: unknown[]) => void;

/**
 * Subscribes one listener to a host event and returns its removal. Hosts
 * differ (Tavern Helper's `eventOn`/`eventRemoveListener`, SillyTavern's
 * `eventSource`), so each caller adapts its host's emitter to this shape.
 */
export type HostEventSource = (event: string, listener: HostEventListener) => () => void;

/** Subscribes for as long as `scope` lasts; ending the scope removes the listener. */
export function subscribeHostEvent(
  scope: HostOperationScope,
  source: HostEventSource,
  event: string,
  listener: HostEventListener,
): void {
  scope.throwIfEnded();
  scope.defer(source(event, listener));
}

/** Events observed by a watch that its owner has not taken yet. */
export interface HostEventWatch {
  /**
   * Resolves with the arguments of the latest accepted event since the last
   * call, at once if one is waiting, or `null` once `deadlineAt` (a time on
   * the scope's `timers.now()` clock) passes first. Events received together are
   * taken together. Rejects with the scope's reason when it ends.
   */
  next(deadlineAt: number): Promise<readonly unknown[] | null>;
}

/**
 * Starts observing an event before the operation that should cause it, so a
 * confirmation cannot be missed. The subscription and every wait timer belong
 * to `scope`.
 */
export function watchHostEvent(
  scope: HostOperationScope,
  source: HostEventSource,
  event: string,
  accept: (...args: unknown[]) => boolean = () => true,
): HostEventWatch {
  let latest: readonly unknown[] | null = null;
  let wake: (() => void) | undefined;
  subscribeHostEvent(scope, source, event, (...args) => {
    let accepted = false;
    try {
      accepted = accept(...args);
      // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- A malformed host event confirms nothing; the watch keeps waiting, and at its deadline the caller handles the missing confirmation.
    } catch {
      // A malformed host event confirms nothing.
    }
    if (!accepted) return;
    latest = args;
    wake?.();
  });
  return Object.freeze({
    next: async (deadlineAt: number) => {
      scope.throwIfEnded();
      const { timers } = scope;
      const remaining = deadlineAt - timers.now();
      if (latest === null && remaining > 0) {
        let timer: unknown;
        let onAbort: (() => void) | undefined;
        const release = () => { if (timer !== undefined) timers.clearTimeout(timer); };
        const withdraw = scope.defer(release);
        try {
          await new Promise<void>((resolve, reject) => {
            wake = resolve;
            onAbort = () => reject(readAbortReason(scope.signal));
            timer = timers.setTimeout(resolve, remaining);
            scope.signal.addEventListener('abort', onAbort, { once: true });
          });
        } finally {
          release();
          withdraw();
          wake = undefined;
          if (onAbort !== undefined) scope.signal.removeEventListener('abort', onAbort);
        }
      }
      const taken = latest;
      latest = null;
      return taken;
    },
  });
}
