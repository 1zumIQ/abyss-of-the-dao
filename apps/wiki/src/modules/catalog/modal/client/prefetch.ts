import { resolveModalRoutePrefetchTarget } from '@/modules/catalog/modal/routes';

type FullRoutePrefetchOptions = {
  kind: 'full';
  onInvalidate: () => void;
};

type AutoRoutePrefetchOptions = {
  onInvalidate: () => void;
};

type RoutePrefetchOptions = FullRoutePrefetchOptions | AutoRoutePrefetchOptions;

type RoutePrefetch = (href: string, options: RoutePrefetchOptions) => void;

type PrefetchRouter = {
  prefetch?: unknown;
};

export type RoutePrefetchKind = 'auto' | 'full';

type PrefetchRouteOptions = {
  kind?: RoutePrefetchKind;
  dedupeKey?: string;
};

// Virtualized rows unmount/remount as the user scrolls, so a per-card ref cannot
// prevent repeated route prefetches on scroll-back. This module-level set dedupes
// active prefetches by route and strength until Next invalidates the cached data.
const prefetchedRoutes = new Set<string>();

export function resetPrefetchedRoutes() {
  prefetchedRoutes.clear();
}

function prefetchedRouteKey(kind: RoutePrefetchKind, key: string): string {
  return `${kind}:${key}`;
}

export function prefetchRoute(router: PrefetchRouter, href: string, options: PrefetchRouteOptions = {}) {
  if (typeof router.prefetch !== 'function') return;
  const kind = options.kind ?? 'auto';
  const routeKey = prefetchedRouteKey(kind, options.dedupeKey ?? href);
  if (prefetchedRoutes.has(routeKey)) return;
  prefetchedRoutes.add(routeKey);

  const onInvalidate = () => {
    prefetchedRoutes.delete(routeKey);
  };

  // Next's public router.prefetch type omits `kind`, but Link prefetch={true}
  // and the App Router runtime both use this value for full route data prefetch.
  const prefetchOptions = kind === 'full'
    ? { kind: 'full', onInvalidate } as const
    : { onInvalidate };
  (router.prefetch as RoutePrefetch)(href, prefetchOptions);
}

export function prefetchFullRoute(router: PrefetchRouter, href: string) {
  prefetchRoute(router, href, { kind: 'full' });
}

export function prefetchModalRoute(router: PrefetchRouter, href: string, options: PrefetchRouteOptions = {}) {
  const target = resolveModalRoutePrefetchTarget(href);
  prefetchRoute(router, target.href, { ...options, dedupeKey: target.dedupeKey });
}

export function prefetchFullModalRoute(router: PrefetchRouter, href: string) {
  prefetchModalRoute(router, href, { kind: 'full' });
}
