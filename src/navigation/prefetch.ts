type FullPrefetchOptions = {
  kind: 'full';
};

type FullRoutePrefetch = (href: string, options: FullPrefetchOptions) => void;

type PrefetchRouter = {
  prefetch?: unknown;
};

const MODAL_IMAGE_PREFETCH_ATTRIBUTE = 'data-daoyuan-modal-prefetch';

export function prefetchFullRoute(router: PrefetchRouter, href: string) {
  if (typeof router.prefetch !== 'function') return;

  // Next's public router.prefetch type omits `kind`, but Link prefetch={true}
  // and the App Router runtime both use this value for full route data prefetch.
  (router.prefetch as FullRoutePrefetch)(href, { kind: 'full' });
}

export function prefetchModalThumbnail(href: string | undefined) {
  const imageHref = href?.trim();
  if (!imageHref || typeof document === 'undefined') return;

  const existingPrefetch = Array.from(document.head.querySelectorAll<HTMLLinkElement>('link[rel="prefetch"][as="image"]'))
    .some((link) => link.getAttribute('href') === imageHref);
  if (existingPrefetch) return;

  const link = document.createElement('link');
  link.rel = 'prefetch';
  link.as = 'image';
  link.setAttribute('rel', 'prefetch');
  link.setAttribute('as', 'image');
  link.setAttribute('href', imageHref);
  link.setAttribute(MODAL_IMAGE_PREFETCH_ATTRIBUTE, 'image');
  document.head.append(link);
}
