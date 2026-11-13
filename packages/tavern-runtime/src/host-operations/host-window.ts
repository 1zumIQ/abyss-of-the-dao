import { isHostRecord } from './values';

/** SillyTavern's `getContext()` result: an untyped host record read field by field. */
type SillyTavernContext = Record<string, unknown>;

function hostRecord(value: unknown): Record<string, unknown> | null {
  return isHostRecord(value) ? value : null;
}

/** The window's `SillyTavern` global, or null when this window has none. */
export function findSillyTavern(sourceWindow: Window): Record<string, unknown> | null {
  return hostRecord(Reflect.get(sourceWindow, 'SillyTavern'));
}

/** The window's Tavern Helper global, or null when Tavern Helper is not installed. */
export function findTavernHelper(sourceWindow: Window): Record<string, unknown> | null {
  return hostRecord(Reflect.get(sourceWindow, 'TavernHelper'));
}

/**
 * The current SillyTavern context, or null when the window exposes none. A
 * throwing `getContext` is a host failure and propagates.
 */
export function findSillyTavernContext(sourceWindow: Window): SillyTavernContext | null {
  const sillyTavern = findSillyTavern(sourceWindow);
  const getContext = sillyTavern?.getContext;
  if (typeof getContext !== 'function') return null;
  return hostRecord(getContext.call(sillyTavern));
}

const OWNER_SEARCH_DEPTH = 8;

/**
 * The outermost same-origin window exposing `SillyTavern`, or null. Tavern
 * Helper projects `SillyTavern` into every message iframe, so a script frame
 * continues to the outer owner, whose storage, locks and reload it shares.
 */
export function findTavernOwnerWindow(frameWindow: Window): Window | null {
  let current = frameWindow;
  let owner: Window | null = null;
  for (let depth = 0; depth < OWNER_SEARCH_DEPTH; depth += 1) {
    if (findSillyTavern(current) !== null) owner = current;
    if (current.parent === current) break;
    try {
      void current.parent.document;
      current = current.parent;
    } catch {
      break;
    }
  }
  return owner;
}

/**
 * The window whose `fetch` reaches SillyTavern's HTTP API: the Tavern page,
 * which SillyTavern itself requests through. A host that serves `/api` inside
 * the page instead of from a server only routes the fetch it patched.
 * TauriTavern always patches the page. It patches a script frame only while
 * its observer runs: not between a re-navigation and the frame's `load`, and
 * never for a frame created after a cancelled page navigation (an external
 * link, a download). An unpatched frame's request receives the app shell as a
 * 200 HTML page. Where Tavern Helper proxies a frame's
 * `window.parent`, the proxy answers `fetch` bound to the page. Without an
 * owner the frame is its own HTTP window.
 */
export function findTavernHttpWindow(frameWindow: Window): Window {
  return findTavernOwnerWindow(frameWindow) ?? frameWindow;
}

export function readSillyTavernContext(sourceWindow: Window): SillyTavernContext {
  const context = findSillyTavernContext(sourceWindow);
  if (context === null) throw new TypeError('SillyTavern context is unavailable');
  return context;
}
