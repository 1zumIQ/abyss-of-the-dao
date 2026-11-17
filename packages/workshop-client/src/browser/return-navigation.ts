import type { MouseEvent } from 'react';

// TypeScript's lib.dom lacks a complete Navigation interface; declare only the subset used here.
type NavigationEntryLike = Readonly<{ index: number; url: string | null }>;
type NavigationLike = Readonly<{
  currentEntry: NavigationEntryLike | null;
  entries(): readonly NavigationEntryLike[];
}>;

function browserNavigation(): NavigationLike | null {
  const navigation = (window as Window & { navigation?: NavigationLike }).navigation;
  return navigation?.currentEntry ? navigation : null;
}

function normalizedPathname(url: string): string {
  const { pathname } = new URL(url, window.location.origin);
  return pathname.length > 1 ? pathname.replace(/\/+$/u, '') : pathname;
}

/**
 * Steps from the current entry back to the nearest earlier session entry on the destination's path, or null
 * when the session holds none or the browser does not list entries. That entry keeps its own query (sort,
 * filters, cursors), history state and scroll position, which a fresh navigation to the destination would lose.
 */
export function returnTraversalDelta(destination: string): number | null {
  const navigation = browserNavigation();
  const current = navigation?.currentEntry;
  if (!navigation || !current) return null;
  const destinationPath = normalizedPathname(destination);
  const entries = navigation.entries();
  for (let index = current.index - 1; index >= 0; index -= 1) {
    const url = entries[index]?.url;
    if (url && normalizedPathname(url) === destinationPath) return index - current.index;
  }
  return null;
}

/** A plain primary click, which a link may take over; modified clicks keep their native meaning. */
function isPlainPrimaryClick(event: MouseEvent<HTMLElement>): boolean {
  return !event.defaultPrevented
    && event.button === 0
    && !event.metaKey
    && !event.ctrlKey
    && !event.shiftKey
    && !event.altKey;
}

/**
 * The one return policy for Workshop links back to a list, directory or dashboard: when the destination
 * already has an earlier entry in this session, traverse back to it, restoring its URL state, history state
 * and scroll. Otherwise (no such entry, or a browser that does not list entries) the link navigates to its
 * href as usual. Returns whether it took over the click.
 */
export function returnToEarlierEntry(event: MouseEvent<HTMLElement>, destination: string): boolean {
  if (!isPlainPrimaryClick(event)) return false;
  const delta = returnTraversalDelta(destination);
  if (delta === null) return false;
  event.preventDefault();
  window.history.go(delta);
  return true;
}
