const MOBILE_MODAL_MEDIA_QUERY = '(max-width: 45rem)';
const MOBILE_MODAL_FALLBACK_MAX_WIDTH = 45 * 16;

let mobileModalMediaQueryList: MediaQueryList | undefined;

function getMobileModalMediaQueryList(): MediaQueryList | undefined {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
  mobileModalMediaQueryList ??= window.matchMedia(MOBILE_MODAL_MEDIA_QUERY);
  return mobileModalMediaQueryList;
}

export function isMobileModalViewport(): boolean {
  const mediaQueryList = getMobileModalMediaQueryList();
  if (mediaQueryList) return mediaQueryList.matches;
  return typeof window !== 'undefined' && window.innerWidth <= MOBILE_MODAL_FALLBACK_MAX_WIDTH;
}

export function subscribeToModalViewportChanges(onStoreChange: () => void): () => void {
  const mediaQueryList = getMobileModalMediaQueryList();
  if (!mediaQueryList) {
    if (typeof window === 'undefined') return () => {};
    window.addEventListener('resize', onStoreChange);
    return () => window.removeEventListener('resize', onStoreChange);
  }

  mediaQueryList.addEventListener('change', onStoreChange);
  return () => mediaQueryList.removeEventListener('change', onStoreChange);
}

export function getModalViewportServerSnapshot(): boolean {
  return false;
}
