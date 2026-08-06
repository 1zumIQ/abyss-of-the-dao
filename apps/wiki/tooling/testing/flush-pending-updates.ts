import { act } from '@testing-library/react';

// jsdom animation frames fire on a ~18ms timer and jsdom has no layout, so
// deferred measurement and idle-callback work lands outside act unless the
// test settles it explicitly. One frame plus margin covers both.
const FRAME_AND_IDLE_WAIT_MS = 25;

/**
 * Settles deferred React state updates inside act.
 *
 * Wiki components defer state updates through queueMicrotask (window
 * virtualizer enabling, modal navigation depth commits, applause gesture
 * settlement and feedback presentation) and through requestAnimationFrame
 * (grid measurement) or short timers (feedback exit animations, applause
 * auto-close). Waiting inside act keeps those updates wrapped — React drains
 * the microtask chains itself while the act is open — instead of letting them
 * log "not wrapped in act" noise between the test's act() calls.
 *
 * The default wait covers one jsdom animation frame and idle callbacks, but
 * only for timers already scheduled when the flush runs. Pass a `waitMs` that
 * exceeds the longest component timer the test leaves pending (for example
 * the applause announcement debounce needs `flushPendingUpdates(400)`). Timers
 * that fire after cleanup unmounts the tree are harmless.
 */
export async function flushPendingUpdates(waitMs = FRAME_AND_IDLE_WAIT_MS): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  });
}
