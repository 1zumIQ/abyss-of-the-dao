type FullPrefetchOptions = {
  kind: 'full';
};

type FullRoutePrefetch = (href: string, options: FullPrefetchOptions) => void;

type PrefetchRouter = {
  prefetch?: unknown;
};

const MODAL_IMAGE_PRELOAD_ATTRIBUTE = 'data-daoyuan-modal-preload';

export function prefetchFullRoute(router: PrefetchRouter, href: string) {
  if (typeof router.prefetch !== 'function') return;

  // Next's public router.prefetch type omits `kind`, but Link prefetch={true}
  // and the App Router runtime both use this value for full route data prefetch.
  (router.prefetch as FullRoutePrefetch)(href, { kind: 'full' });
}

export function preloadModalThumbnail(href: string | undefined) {
  const imageHref = href?.trim();
  if (!imageHref || typeof document === 'undefined') return;

  const existingPreload = Array.from(document.head.querySelectorAll<HTMLLinkElement>('link[rel="preload"][as="image"]'))
    .some((link) => link.getAttribute('href') === imageHref);
  if (existingPreload) return;

  const link = document.createElement('link');
  link.rel = 'preload';
  link.as = 'image';
  link.setAttribute('rel', 'preload');
  link.setAttribute('as', 'image');
  link.setAttribute('href', imageHref);
  link.setAttribute(MODAL_IMAGE_PRELOAD_ATTRIBUTE, 'image');
  document.head.append(link);
}
