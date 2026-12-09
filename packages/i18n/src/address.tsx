'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

import { systemTimers, type TimerPort } from '@daoyuan/effect-kit/timer-port';
import { getSavedClientLocale, setClientLocale } from '@daoyuan/i18n/browser';
import type { Locale } from '@daoyuan/i18n/core';
import { replaceLocaleAddress } from '@daoyuan/i18n/react';
import { pathnameLocale, type LocaleBasePath } from '@daoyuan/i18n/routing';

/**
 * Keeps a top-level page's address in its server-rendered `locale` after
 * every navigation, so it moves only once a render in that locale commits: Chinese pages read `/zh/...`, English pages the unprefixed path,
 * so a copied or natively shared address previews in the reader's language.
 *
 * Arriving on an explicit locale URL with no saved preference adopts that
 * locale, so the next unprefixed link keeps the language the visitor was sent
 * in; a saved choice is never overwritten. Embedded documents keep the address
 * their host chose. While `paused`, another owner (such as a route modal that
 * projects its own address) controls the URL; the address is reconciled when
 * the pause ends.
 */
export function LocaleAddress({ basePath = '', locale, paused = false, timers = systemTimers }: Readonly<{
  basePath?: LocaleBasePath;
  locale: Locale;
  paused?: boolean;
  /** Times the settle where the browser has no idle callback (Safari); tests pass virtual ones. */
  timers?: TimerPort;
}>) {
  const pathname = usePathname();

  useEffect(() => {
    if (paused || window.parent !== window) return;
    return afterDocumentSettles(timers, () => {
      const explicit = pathnameLocale(window.location.pathname, basePath);
      if (explicit !== null && explicit === locale && getSavedClientLocale() === null) setClientLocale(explicit);
      replaceLocaleAddress(locale, basePath);
    });
  }, [basePath, locale, pathname, paused, timers]);

  return null;
}

/**
 * Run `task` once the document has loaded and the browser is idle. Suspense
 * boundaries still hydrating read the pathname the server rendered, so the
 * address must not change under them; later navigations settle at once.
 */
function afterDocumentSettles(timers: TimerPort, task: () => void): () => void {
  let cancelled = false;
  let cancelIdle = () => {};
  const runWhenIdle = () => {
    if (cancelled) return;
    if (typeof window.requestIdleCallback === 'function') {
      const handle = window.requestIdleCallback(() => { if (!cancelled) task(); }, { timeout: 2000 });
      cancelIdle = () => window.cancelIdleCallback(handle);
    } else {
      const handle = timers.setTimeout(() => { if (!cancelled) task(); }, 0);
      cancelIdle = () => { timers.clearTimeout(handle); };
    }
  };
  if (document.readyState === 'complete') runWhenIdle();
  else window.addEventListener('load', runWhenIdle, { once: true });
  return () => {
    cancelled = true;
    window.removeEventListener('load', runWhenIdle);
    cancelIdle();
  };
}
