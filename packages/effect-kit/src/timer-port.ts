/**
 * The time seam for entries that must not load Effect: loaders and bridge
 * clients whose whole bundle is a few kilobytes. Everything else uses Effect's
 * `Clock`. A module takes a `TimerPort` as an option, defaulting to
 * `systemTimers`; its tests pass `createVirtualTimers()` from
 * `@daoyuan/effect-kit/testing/virtual-timers`.
 *
 * This file imports nothing, so it adds no code to a closure beyond itself.
 */
export type TimerHandle = unknown;

export type TimerPort = Readonly<{
  /** Milliseconds on a monotonic clock; only differences are meaningful. */
  now: () => number;
  setTimeout: (callback: () => void, delayMs: number) => TimerHandle;
  clearTimeout: (handle: TimerHandle) => void;
}>;

export const systemTimers: TimerPort = {
  now: () => performance.now(),
  setTimeout: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
  clearTimeout: (handle) => { globalThis.clearTimeout(handle as Parameters<typeof globalThis.clearTimeout>[0]); },
};

/**
 * A `TimerPort` over one window's own timers and monotonic clock, for code
 * that arms a timer in a realm other than its own (a host page, a display
 * window): the timer then lives and dies with the window it belongs to. A
 * window without `performance` falls back to the wall clock.
 */
export function windowTimers(view: Window): TimerPort {
  return {
    now: () => (typeof view.performance === 'undefined' ? Date.now() : view.performance.now()),
    setTimeout: (callback, delayMs) => view.setTimeout(callback, delayMs),
    clearTimeout: (handle) => { view.clearTimeout(handle as number | undefined); },
  };
}
