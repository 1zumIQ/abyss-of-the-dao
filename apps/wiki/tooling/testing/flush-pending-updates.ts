import { act } from '@testing-library/react';

/**
 * Flushes deferred React state updates inside act.
 *
 * Wiki components defer state updates through queueMicrotask (window
 * virtualizer enabling, modal navigation depth commits, applause gesture
 * settlement and feedback presentation) and through requestAnimationFrame
 * (grid measurement) or short timers (feedback exit animations, applause
 * auto-close). jsdom has no layout and its animation frames fire on a ~18ms
 * timer, so those updates can land between the test's act() calls and log
 * "not wrapped in act" noise. Waiting inside act keeps every pending update
 * wrapped; React drains microtask chains itself while the act is open.
 *
 * The default `waitMs` (25) covers microtasks, one animation frame, and idle
 * callbacks, but only timers that are already scheduled when the flush is
 * called. Pass a `waitMs` that exceeds the longest component timer the test
 * leaves pending — measured from the moment the flush runs, not from when the
 * timer was scheduled (for example the applause announcement debounce needs
 * `flushPendingUpdates(400)`). Timers that fire after the flush completes and
 * after the test's cleanup unmounts the tree are harmless.
 */
export async function flushPendingUpdates(waitMs = 25): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  });
}
