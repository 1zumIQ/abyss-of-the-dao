type FullPrefetchOptions = {
  kind: 'full';
};

type FullRoutePrefetch = (href: string, options: FullPrefetchOptions) => void;

type PrefetchRouter = {
  prefetch?: unknown;
};

export function prefetchFullRoute(router: PrefetchRouter, href: string) {
  if (typeof router.prefetch !== 'function') return;

  // Next's public router.prefetch type omits `kind`, but Link prefetch={true}
  // and the App Router runtime both use this value for full route data prefetch.
  (router.prefetch as FullRoutePrefetch)(href, { kind: 'full' });
}
