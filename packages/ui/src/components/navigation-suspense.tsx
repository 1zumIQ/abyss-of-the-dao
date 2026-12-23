'use client';

import { Suspense, useState, type ReactNode } from 'react';

import { useHydrated } from '@daoyuan/ui/use-hydrated';

/**
 * A page's loading boundary for client navigations. A document renders its
 * content without one: React sends a boundary's content as a hidden segment
 * that a script moves into place whenever it is still pending at the shell or
 * larger than a progressive chunk, so a page behind a plain `Suspense` shows
 * only its fallback until scripts run. The stored document is complete before
 * it is sent, and the site preloader covers it while it hydrates, so the
 * boundary has nothing to add there.
 */
export function NavigationSuspense({ fallback, children }: Readonly<{ fallback: ReactNode; children: ReactNode }>) {
  const hydrated = useHydrated();
  // The mount decides: adding the boundary once hydrated would remount the page.
  const [navigated] = useState(hydrated);
  return navigated ? <Suspense fallback={fallback}>{children}</Suspense> : children;
}
