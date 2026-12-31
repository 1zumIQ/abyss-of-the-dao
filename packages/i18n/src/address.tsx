'use client';

import { useEffect, type ReactNode } from 'react';
import { useParams, usePathname, useRouter } from 'next/navigation';
import * as Effect from 'effect/Effect';

import { fork, liveRunner, type EffectRunner } from '@daoyuan/effect-kit/run';
import { getSavedClientLocale, setClientLocale } from '@daoyuan/i18n/browser';
import { parseLocale, type Locale } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { localizedPathname, pathnameLocale, type LocaleBasePath } from '@daoyuan/i18n/routing';

/**
 * The locale the current route was rendered in. An in-app navigation renders
 * the visitor's preference but keeps the mounted `[locale]` layout, so only the
 * route's own params name the language of every render. `null` while a loading
 * shell shows whose params come from an address without a locale.
 */
function useRouteLocale(): Locale | null {
  return parseLocale(useParams<{ locale: string }>().locale);
}

/**
 * The language of the pages below a `[locale]` layout. A choice refreshes the
 * route, which also clears what the router cached in the old language.
 */
export function RouteLocaleProvider({ children, initialLocale }: Readonly<{
  children: ReactNode;
  /** The locale of the layout's own render. */
  initialLocale: Locale;
}>) {
  const router = useRouter();
  return (
    <LocaleProvider initialLocale={useRouteLocale() ?? initialLocale} localizesLinks onLocaleChange={router.refresh}>
      {children}
    </LocaleProvider>
  );
}

/**
 * Keeps a top-level page's address in the locale its route was rendered in, so
 * it moves only once a render in that locale commits: Chinese pages read
 * `/zh/...`, English pages the unprefixed path, and a copied or natively shared
 * address previews in the reader's language.
 *
 * Arriving on an explicit locale URL with no saved preference adopts that
 * locale before any link prefetches, so every later request keeps the language
 * the visitor was sent in; a saved choice is never overwritten. Embedded
 * documents keep the address their host chose. While `paused`, another owner
 * (such as a route modal that projects its own address) controls the URL; the
 * address is reconciled when the pause ends.
 */
export function LocaleAddress({ basePath = '', paused = false, runner = liveRunner }: Readonly<{
  basePath?: LocaleBasePath;
  paused?: boolean;
  /** Times the settle where the browser has no idle callback (Safari); tests pass one with a virtual clock. */
  runner?: EffectRunner;
}>) {
  const locale = useRouteLocale();
  const pathname = usePathname();

  useEffect(() => {
    if (locale === null || window.parent !== window || getSavedClientLocale() !== null) return;
    if (pathnameLocale(window.location.pathname, basePath) === locale) setClientLocale(locale);
  }, [basePath, locale]);

  useEffect(() => {
    if (locale === null || paused || window.parent !== window) return;
    return afterDocumentSettles(runner, () => replaceLocaleAddress(locale, basePath));
  }, [basePath, locale, pathname, paused, runner]);

  return null;
}

/**
 * Move the address bar to `locale`'s URL of the current page without
 * navigating. Write it only between navigations: the router discards a
 * pending navigation when the address changes under it.
 */
function replaceLocaleAddress(locale: Locale, basePath: LocaleBasePath): void {
  const { pathname, search, hash } = window.location;
  const target = localizedPathname(pathname, locale, basePath);
  // Changing the language keeps the same entry, including its pagination and selection.
  if (target !== pathname) window.history.replaceState(window.history.state, '', `${target}${search}${hash}`);
}

/**
 * Run `task` once the document has loaded and the browser is idle. Suspense
 * boundaries still hydrating read the pathname the server rendered, so the
 * address must not change under them; later navigations settle at once.
 */
function afterDocumentSettles(runner: EffectRunner, task: () => void): () => void {
  let cancelled = false;
  let cancelIdle = () => {};
  const runWhenIdle = () => {
    if (cancelled) return;
    if (typeof window.requestIdleCallback === 'function') {
      const handle = window.requestIdleCallback(() => { if (!cancelled) task(); }, { timeout: 2000 });
      cancelIdle = () => window.cancelIdleCallback(handle);
    } else {
      // A zero sleep would run at once; one millisecond waits for a later timer turn, as `setTimeout(0)` did.
      const settled = fork(Effect.sleep(1).pipe(Effect.andThen(Effect.sync(() => { if (!cancelled) task(); }))), { runner });
      cancelIdle = () => { settled.interruptUnsafe(); };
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
