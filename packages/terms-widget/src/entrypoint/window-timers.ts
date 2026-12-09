import type { TimerPort } from '@daoyuan/effect-kit/timer-port';

/**
 * A TimerPort over a window's own timers and monotonic clock: the default of
 * code that used that window's timers directly, so a caller that passes no
 * port keeps the realm whose lifetime bounds the timer.
 */
export function windowTimers(view: Window): TimerPort {
  return {
    now: () => (typeof view.performance === 'undefined' ? Date.now() : view.performance.now()),
    setTimeout: (callback, delayMs) => view.setTimeout(callback, delayMs),
    clearTimeout: (handle) => { view.clearTimeout(handle as number); },
  };
}
