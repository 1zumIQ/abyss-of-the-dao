import type { TimerPort } from '@daoyuan/effect-kit/timer-port';

/**
 * The timers of one Tavern page. A deadline the bootstrap arms on the host
 * page keeps that realm's clock, which every runner frame of the page shares
 * and which outlives the frame that armed it.
 */
export function pageTimers(page: Window): TimerPort {
  return {
    now: () => page.performance.now(),
    setTimeout: (callback, delayMs) => page.setTimeout(callback, delayMs),
    clearTimeout: (handle) => { page.clearTimeout(handle as number | undefined); },
  };
}
