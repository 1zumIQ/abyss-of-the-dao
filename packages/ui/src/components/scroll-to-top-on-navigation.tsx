'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { publicPathname } from '@daoyuan/i18n/routing';
import { windowNavigation } from '@daoyuan/ui/return-navigation';

export type ScrollToTopOnNavigationProps = {
  /** Skip scrolling if either endpoint matches these prefixes. Supports explicit scroll:false navigation such as Wiki /modal/* routes, where opening, switching and closing preserve background scroll. */
  skipPathnamePrefixes?: readonly string[];
  /** Skip scrolling if a matching element exists after a path change. Intercepted modal routes change URL and history while preserving background scroll. Their immediately mounted role="dialog" overlay distinguishes overlay navigation from a new page. */
  skipWhenSelector?: string;
};

function rememberEntries(keys: Set<string>, entries: readonly NavigationHistoryEntry[]) {
  // A new push after Back drops forward entries. Do not retain their keys for the document's lifetime.
  keys.clear();
  for (const entry of entries) {
    if (entry.key) keys.add(entry.key);
  }
}

/**
 * App Router 16 may preserve window scroll when navigating to a prefetched static page without a new segment. Reset scroll synchronously after SPA push navigation; leave back/forward restoration to Next.js.
 * Distinguish push from traversal with Navigation API entry keys: push creates an unseen key, traversal returns to a known key, and replace keeps the same key. This also detects pushes that truncate forward history without changing history.length.
 * Without Navigation API, including older browsers and jsdom, use history.length as a fallback. A push normally changes the length; traversal and replace do not. A push after going back one entry can truncate forward history and keep the same length, which cannot be distinguished from traversal. Leave scrolling to Next.js in that fallback case.
 */
export function ScrollToTopOnNavigation({
  skipPathnamePrefixes,
  skipWhenSelector,
}: ScrollToTopOnNavigationProps) {
  const pathname = publicPathname(usePathname());
  const previousPathnameRef = useRef(pathname);
  const historyLengthRef = useRef(0);
  const seenEntryKeysRef = useRef(new Set<string>());

  useEffect(() => {
    historyLengthRef.current = window.history.length;
    // Include all existing session history keys at mount. Returning to entries created before mount or refresh is traversal and must not scroll.
    const navigation = windowNavigation();
    if (navigation) rememberEntries(seenEntryKeysRef.current, navigation.entries());
  }, []);

  // Hash navigation changes history.length without changing pathname and can shift the baseline. Synchronize it after traversal to avoid interpreting a later return as push. This only calibrates the baseline; length changes still identify pushes.
  useEffect(() => {
    const syncHistoryLength = () => {
      historyLengthRef.current = window.history.length;
    };
    window.addEventListener('hashchange', syncHistoryLength);
    window.addEventListener('popstate', syncHistoryLength);
    return () => {
      window.removeEventListener('hashchange', syncHistoryLength);
      window.removeEventListener('popstate', syncHistoryLength);
    };
  }, []);

  useEffect(() => {
    const previousPathname = previousPathnameRef.current;
    previousPathnameRef.current = pathname;
    if (pathname === previousPathname) return;

    // Detect and record new history entries before applying skip rules. Skipped modal navigation still creates entries whose keys must be recorded, so closing the modal is recognized as traversal.
    const navigation = windowNavigation();
    let isNewHistoryEntry: boolean;
    if (navigation?.currentEntry) {
      const key = navigation.currentEntry.key;
      const seenKeys = seenEntryKeysRef.current;
      isNewHistoryEntry = !seenKeys.has(key);
      if (isNewHistoryEntry) rememberEntries(seenKeys, navigation.entries());
    } else {
      const historyLength = window.history.length;
      isNewHistoryEntry = historyLength !== historyLengthRef.current;
      historyLengthRef.current = historyLength;
    }
    if (!isNewHistoryEntry) return;
    if (
      skipPathnamePrefixes?.some(
        (prefix) => previousPathname.startsWith(prefix) || pathname.startsWith(prefix),
      )
    ) {
      return;
    }
    if (skipWhenSelector && document.querySelector(skipWhenSelector)) return;
    // Use instant to override CSS scroll-behavior:smooth and reset synchronously without competing with App Router or window virtualizer scrolling.
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [pathname, skipPathnamePrefixes, skipWhenSelector]);

  return null;
}
