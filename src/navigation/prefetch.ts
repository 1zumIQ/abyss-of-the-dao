type FullPrefetchOptions = {
  kind: 'full';
};

type FullRoutePrefetch = (href: string, options: FullPrefetchOptions) => void;

type PrefetchRouter = {
  prefetch?: unknown;
};

const MODAL_IMAGE_PREFETCH_ATTRIBUTE = 'data-daoyuan-modal-prefetch';

// Virtualized rows unmount/remount as the user scrolls, so a per-card ref cannot
// prevent the same route being prefetched again on scroll-back. This module-level
// set guarantees each route is full-prefetched at most once per page session.
const prefetchedRoutes = new Set<string>();

function comparableResourceUrl(href: string): string {
  if (typeof document === 'undefined') return href;

  try {
    return new URL(href, document.baseURI).href;
  } catch {
    return href;
  }
}

function isImageAlreadyInDocument(imageHref: string): boolean {
  const targetHref = comparableResourceUrl(imageHref);

  return Array.from(document.images).some((image) => (
    [image.currentSrc, image.src, image.getAttribute('src') ?? '']
      .filter(Boolean)
      .some((candidate) => comparableResourceUrl(candidate) === targetHref)
  ));
}

function isImageHintAlreadyInHead(imageHref: string): boolean {
  const targetHref = comparableResourceUrl(imageHref);

  return Array.from(document.head.querySelectorAll<HTMLLinkElement>('link[as="image"]'))
    .some((link) => (
      (link.rel === 'preload' || link.rel === 'prefetch')
      && comparableResourceUrl(link.getAttribute('href') ?? '') === targetHref
    ));
}

export function resetPrefetchedRoutes() {
  prefetchedRoutes.clear();
}

export function prefetchFullRoute(router: PrefetchRouter, href: string) {
  if (typeof router.prefetch !== 'function') return;
  if (prefetchedRoutes.has(href)) return;
  prefetchedRoutes.add(href);

  // Next's public router.prefetch type omits `kind`, but Link prefetch={true}
  // and the App Router runtime both use this value for full route data prefetch.
  (router.prefetch as FullRoutePrefetch)(href, { kind: 'full' });
}

export function prefetchModalThumbnail(href: string | undefined) {
  const imageHref = href?.trim();
  if (!imageHref || typeof document === 'undefined') return;
  if (isImageAlreadyInDocument(imageHref)) return;
  if (isImageHintAlreadyInHead(imageHref)) return;

  const link = document.createElement('link');
  link.rel = 'preload';
  link.as = 'image';
  link.setAttribute('rel', 'preload');
  link.setAttribute('as', 'image');
  link.setAttribute('href', imageHref);
  link.setAttribute(MODAL_IMAGE_PREFETCH_ATTRIBUTE, 'image');
  document.head.append(link);
}
