import type { CSSProperties } from 'react';

/** Where the detail modal takes its phone layout. */
export const MOBILE_MODAL_QUERY = '(max-width: 45rem)';
const MOBILE_MODAL_FALLBACK_MAX_WIDTH = 45 * 16;

export function getMobileModalMediaQueryList(): MediaQueryList | undefined {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return undefined;
  }
  return window.matchMedia(MOBILE_MODAL_QUERY);
}

/** Whether the viewport shows the modal's phone layout. */
export function isMobileModalViewport(): boolean {
  const mediaQueryList = getMobileModalMediaQueryList();
  if (mediaQueryList) return mediaQueryList.matches;
  return typeof window !== 'undefined'
    && window.innerWidth <= MOBILE_MODAL_FALLBACK_MAX_WIDTH;
}

/** Intrinsic dimensions at the image-renderer boundary; missing sizes use the Wiki baseline. */
type ModalImageSize = Readonly<{ width?: number; height?: number }>;

export type ModalMediaStyle = CSSProperties & {
  '--modal-media-aspect': string;
  '--modal-image-aspect': string;
  '--modal-image-height-ratio': string;
};

export function getModalImageAspect(size: ModalImageSize | undefined): number | undefined {
  const width = size?.width;
  const height = size?.height;
  if (typeof width !== 'number' || typeof height !== 'number') return undefined;
  const aspect = width / height;
  // Finite, positive sides can still overflow or underflow their ratio or its inverse.
  return Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0
    && Number.isFinite(aspect) && Number.isFinite(1 / aspect)
    ? aspect
    : undefined;
}

/** The same portrait geometry for loading, Wiki and Workshop images. */
export function getModalMediaStyle(size: ModalImageSize | undefined): ModalMediaStyle {
  const aspect = getModalImageAspect(size) ?? 0.667;
  // Never round a positive ratio or its reciprocal to a CSS zero.
  const format = (value: number) => String(Number(value.toFixed(3)) || value);
  return {
    '--modal-media-aspect': format(Math.min(0.78, Math.max(0.62, aspect))),
    '--modal-image-aspect': format(aspect),
    '--modal-image-height-ratio': format(1 / aspect),
  };
}

/**
 * Calls `measure` before the next paint and, unless `once`, on each resize.
 * The first call comes from the observer, once the browser has laid the commit
 * out, so a mounting modal never forces that layout itself.
 */
export function observeModalLayout(element: HTMLElement, measure: () => void, { once = false } = {}): () => void {
  if (typeof ResizeObserver === 'undefined') {
    measure();
    return () => {};
  }
  const observer = new ResizeObserver(() => {
    if (once) observer.disconnect();
    measure();
  });
  observer.observe(element);
  return () => observer.disconnect();
}

/** Publish intrinsic summary height; CSS owns the padding and viewport budget. */
export function syncModalSummaryHeight(dialog: HTMLElement, summary: HTMLElement): number {
  const height = summary.offsetHeight;
  const value = `${height}px`;
  if (height > 0 && dialog.style.getPropertyValue('--modal-cover-summary-height') !== value) {
    dialog.style.setProperty('--modal-cover-summary-height', value);
  }
  return height;
}
