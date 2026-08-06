import { vi } from 'vitest';

/**
 * Runs animation frames synchronously so deferred measurement state updates
 * land inside the act that scheduled them instead of on jsdom's ~18ms frame
 * timer. Restore with `vi.restoreAllMocks()` / `vi.unstubAllGlobals()` per the
 * test file's existing teardown convention.
 */
export function installSynchronousAnimationFrame(): void {
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    callback(0);
    return 1;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
}
