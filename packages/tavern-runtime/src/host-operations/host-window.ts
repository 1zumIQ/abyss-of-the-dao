import type { HostEventListener, HostEventSource } from './events';
import { isHostRecord, readProperty } from './values';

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

export function nativeTavernEvents(context: SillyTavernContext | null | undefined, first = false): HostEventSource | undefined {
  const source = context?.eventSource;
  if (!isHostRecord(source)) return undefined;
  const on = first ? source.makeFirst : source.on;
  const remove = source.removeListener;
  if (typeof on !== 'function' || typeof remove !== 'function') return undefined;
  return (event, listener) => {
    // The native emitter snapshots its listeners before awaiting each one.
    let live = true;
    const wrapped: HostEventListener = (...args) => { if (live) return listener(...args); };
    on.call(source, event, wrapped);
    return () => {
      if (!live) return;
      live = false;
      remove.call(source, event, wrapped);
    };
  };
}

const OWNER_SEARCH_DEPTH = 8;

/**
 * The page window behind `owner`. Tavern Helper's cleanup protector answers a
 * script frame's `window.parent` with a Proxy of the page that records every
 * write and undoes it when that frame unloads, so state kept on the proxy is
 * neither shared with frames that reach the page directly nor kept after the
 * frame is gone. The proxy passes `document.defaultView` and `SillyTavern`
 * through unchanged; a window whose document names another view that exposes
 * the same `SillyTavern` is such a proxy.
 */
function pageWindowBehind(owner: Window): Window {
  const view = readProperty(readProperty(owner, 'document'), 'defaultView');
  if (!isHostRecord(view)) return owner;
  const sillyTavern = readProperty(view, 'SillyTavern');
  return isHostRecord(sillyTavern) && sillyTavern === readProperty(owner, 'SillyTavern')
    ? view as unknown as Window
    : owner;
}

/**
 * The outermost same-origin window exposing `SillyTavern`, or null. Tavern
 * Helper projects `SillyTavern` into every message iframe, so a script frame
 * continues to the outer owner, whose storage, locks and reload it shares.
 * The result is the page window itself, never Tavern Helper's proxy of it.
 */
export function findTavernOwnerWindow(frameWindow: Window): Window | null {
  let current = frameWindow;
  let owner: Window | null = null;
  for (let depth = 0; depth < OWNER_SEARCH_DEPTH; depth += 1) {
    if (findSillyTavern(current) !== null) owner = current;
    if (current.parent === current) break;
    try {
      // Reading a cross-origin parent's document throws, which ends the search.
      void Reflect.get(current.parent, 'document');
      current = current.parent;
    } catch {
      break;
    }
  }
  return owner === null ? null : pageWindowBehind(owner);
}

/**
 * The window whose `fetch` reaches SillyTavern's HTTP API: the Tavern page,
 * which SillyTavern itself requests through. A host that serves `/api` inside
 * the page instead of from a server only routes the fetch it patched.
 * TauriTavern always patches the page. It patches a script frame only while
 * its observer runs: not between a re-navigation and the frame's `load`, and
 * never for a frame created after a cancelled page navigation (an external
 * link, a download). An unpatched frame's request receives the app shell as a
 * 200 HTML page. Without an owner the frame is its own HTTP window.
 */
export function findTavernHttpWindow(frameWindow: Window): Window {
  return findTavernOwnerWindow(frameWindow) ?? frameWindow;
}

export function readSillyTavernContext(sourceWindow: Window): SillyTavernContext {
  const context = findSillyTavernContext(sourceWindow);
  if (context === null) throw new TypeError('SillyTavern context is unavailable');
  return context;
}

export type TavernChatMessageSummary = Readonly<{
  role: 'assistant' | 'user' | 'system' | 'unknown';
  isHidden: boolean;
}>;

const missingChatRow = Object.freeze({ role: 'unknown', isHidden: false } as const);

/** Only an unavailable native chat permits fallback. A missing row in a live chat has unknown role. */
export function readTavernChatMessageSummary(targetWindow: Window, messageId: number): TavernChatMessageSummary | undefined {
  const context = findSillyTavernContext(targetWindow);
  const chat = context?.chat;
  if (!Array.isArray(chat)) return undefined;
  if (!Number.isInteger(messageId) || messageId < 0 || messageId >= chat.length) return missingChatRow;
  const row: unknown = chat[messageId];
  if (!isHostRecord(row)) return missingChatRow;
  const narrator = readProperty(context?.system_message_types, 'NARRATOR') ?? 'narrator';
  const isNarrator = isHostRecord(row.extra) && row.extra.type === narrator;
  const role = isNarrator ? (row.is_user ? 'unknown' : 'system') : (row.is_user ? 'user' : 'assistant');
  return Object.freeze({ role, isHidden: row.is_system === true });
}
