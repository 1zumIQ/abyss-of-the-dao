import type { MouseEvent } from 'react';

import { isPlainPrimaryClick } from '@daoyuan/ui/plain-primary-click';

// lib.dom types the entries but does not yet expose Navigation on Window.
type NavigationLike = Readonly<{
  currentEntry: NavigationHistoryEntry | null;
  entries(): readonly NavigationHistoryEntry[];
}>;

export function windowNavigation(): NavigationLike | undefined {
  return (window as Window & { navigation?: NavigationLike }).navigation;
}

function normalizedPathname(url: string): string {
  const { pathname } = new URL(url, window.location.origin);
  return pathname.length > 1 ? pathname.replace(/\/+$/u, '') : pathname;
}

/**
 * Return to the nearest earlier entry at the destination's localized path, keeping its query, view state
 * and scroll. Without a match or a browser history listing, leave navigation to the caller.
 */
export function traverseToEarlierEntry(destination: string): boolean {
  const navigation = windowNavigation();
  if (!navigation?.currentEntry) return false;
  const current = navigation.currentEntry.index;
  const destinationPath = normalizedPathname(destination);
  const entries = navigation.entries();
  for (let index = current - 1; index >= 0; index -= 1) {
    const url = entries[index]?.url;
    if (url && normalizedPathname(url) === destinationPath) {
      window.history.go(index - current);
      return true;
    }
  }
  return false;
}

/** Match the rendered link, which includes the page's language even when the route builder omits it. */
export function returnToEarlierEntry(event: MouseEvent<HTMLAnchorElement>): void {
  if (isPlainPrimaryClick(event) && traverseToEarlierEntry(event.currentTarget.href)) {
    event.preventDefault();
  }
}
