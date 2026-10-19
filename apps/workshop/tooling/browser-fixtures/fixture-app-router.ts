import type { AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime';

/** Minimal Next router for fixtures that render `next/link` and route-aware client components. */
export function createFixtureAppRouter(bfcacheId: string): AppRouterInstance {
  return {
    bfcacheId,
    back: () => window.history.back(),
    forward: () => window.history.forward(),
    refresh: () => window.location.reload(),
    push: (href) => window.location.assign(href),
    replace: (href) => window.location.replace(href),
    prefetch: () => undefined,
  };
}
