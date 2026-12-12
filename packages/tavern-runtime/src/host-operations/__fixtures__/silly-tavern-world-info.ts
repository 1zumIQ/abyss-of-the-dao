import { systemTimers, type TimerPort } from '@daoyuan/effect-kit/timer-port';

/** SillyTavern's `debounce_timeout.relaxed`, the delay of its debounced Worldbook save. */
export const NATIVE_WORLDBOOK_SAVE_DELAY_MS = 1_000;

type NativePage = Readonly<{
  /** The page's `worldInfoCache`; native saves store the object itself. */
  cache: Map<string, unknown>;
  fetch: (pathname: string, init: RequestInit) => Promise<unknown>;
  emit: (event: string, ...args: unknown[]) => unknown;
  /** The page's clock; tests pass virtual timers and move them past the debounce. */
  timers?: TimerPort;
}>;

export type NativeWorldbookSave = ((name: string, data: unknown, immediately?: boolean) => Promise<void>) & Readonly<{
  /** Settles once the debounced save that last ran has posted and announced its book. */
  debounced: () => Promise<void>;
}>;

/**
 * SillyTavern's native `saveWorldInfo` (1.18.0–1.19.1, `public/scripts/world-info.js`):
 * it caches the very object it is given, then saves it now or through one
 * debounce shared by every book, so a later debounced call replaces a queued
 * one whatever its book. `_save` cancels the queued call, serializes the
 * object it kept only when it runs, and announces `worldinfo_updated` after the
 * request without reading the response.
 */
export function createNativeWorldbookSave(page: NativePage): NativeWorldbookSave {
  const timers = page.timers ?? systemTimers;
  let queued: unknown;
  let ran: Promise<void> = Promise.resolve();
  const cancelQueued = () => {
    if (queued !== undefined) timers.clearTimeout(queued);
    queued = undefined;
  };
  const save = async (name: string, data: unknown): Promise<void> => {
    cancelQueued();
    await page.fetch('/api/worldinfo/edit', { method: 'POST', body: JSON.stringify({ name, data }) });
    await page.emit('worldinfo_updated', name, data);
  };
  const saveWorldInfo = async (name: string, data: unknown, immediately = false): Promise<void> => {
    page.cache.set(name, data);
    if (immediately) return save(name, data);
    cancelQueued();
    queued = timers.setTimeout(() => {
      queued = undefined;
      // SillyTavern does not observe its debounced save; a test may await it.
      ran = save(name, data);
    }, NATIVE_WORLDBOOK_SAVE_DELAY_MS);
  };
  return Object.assign(saveWorldInfo, { debounced: () => ran });
}
