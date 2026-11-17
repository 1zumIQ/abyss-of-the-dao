/**
 * View state that belongs to one history entry: a page, tab or selection the user returns to with Back or
 * Forward. Values live under one namespaced key of `history.state`, beside the router's own metadata, so they
 * follow the entry (including reloads) and never reach the URL or other entries. Values must be structured-
 * cloneable. Reads decode from `unknown` and fail closed to null.
 */

const HISTORY_ENTRY_STATE_KEY = '__daoyuanWorkshopEntryStateV1';

function entryValues(state: unknown): Readonly<Record<string, unknown>> {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return {};
  const values = (state as Record<string, unknown>)[HISTORY_ENTRY_STATE_KEY];
  return values && typeof values === 'object' && !Array.isArray(values)
    ? values as Record<string, unknown>
    : {};
}

/** The current entry's value for `key`, or null when absent or rejected by `decode`. */
export function readHistoryEntryValue<Value>(
  key: string,
  decode: (value: unknown) => Value | null,
): Value | null {
  if (typeof window === 'undefined') return null;
  const values = entryValues(window.history.state);
  return key in values ? decode(values[key]) : null;
}

/**
 * Records `value` for `key` on the current entry, keeping every other key and the router's state. `url`
 * rewrites the entry's address in the same write, for state that also has a canonical URL.
 */
export function writeHistoryEntryValue(key: string, value: unknown, url?: string): void {
  const state: unknown = window.history.state;
  const base = state && typeof state === 'object' && !Array.isArray(state)
    ? state as Record<string, unknown>
    : {};
  window.history.replaceState(
    { ...base, [HISTORY_ENTRY_STATE_KEY]: { ...entryValues(state), [key]: value } },
    '',
    url ?? window.location.href,
  );
}
