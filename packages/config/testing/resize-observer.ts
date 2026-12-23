import { vi } from 'vitest';

/**
 * Floating surfaces measure themselves with a ResizeObserver, which jsdom lacks. This one never reports, so layout
 * stays jsdom's. Restore with `vi.unstubAllGlobals()`.
 */
export function stubInertResizeObserver(): void {
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  });
}
