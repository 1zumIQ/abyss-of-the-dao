export type DeferredModalCleanup = {
  cancelled: boolean;
  restorePageScroll: () => void;
  restoreFocus?: () => void;
};

type ModalPageScrollLockState = {
  count: number;
  stopPinning: () => void;
  previousBodyOverflow: string;
  previousDocumentOverflow: string;
};

const MODAL_PAGE_SCROLL_PRIME_TTL_MS = 2_000;

let modalPageScrollLockState: ModalPageScrollLockState | null = null;
let primedPageScroll: { x: number; y: number; at: number } | null = null;

/**
 * Captures the page scroll offset synchronously when a modal open is initiated,
 * before the modal-route commit can disturb it. Route commits can transiently
 * detach the background page, collapsing the document and letting the browser
 * clamp the scroll offset; effects that run afterwards would otherwise observe
 * the clamped value instead of the position the user actually left.
 */
export function primeModalPageScrollLock(): void {
  primedPageScroll = { x: window.scrollX, y: window.scrollY, at: Date.now() };
}

function consumePrimedPageScroll(): { x: number; y: number } | null {
  const primed = primedPageScroll;
  primedPageScroll = null;
  if (!primed || Date.now() - primed.at > MODAL_PAGE_SCROLL_PRIME_TTL_MS) return null;
  return primed;
}

export function lockModalPageScroll(): () => void {
  if (!modalPageScrollLockState) {
    const primed = consumePrimedPageScroll();
    const lockedScrollY = primed?.y ?? window.scrollY;
    const lockedScrollX = primed?.x ?? window.scrollX;

    // Route commits can transiently detach the background page, collapsing the
    // document and letting the browser clamp the scroll offset. Re-pin on every
    // frame while locked so the offset recovers as soon as the page can hold it
    // again. `instant` bypasses the global CSS `scroll-behavior: smooth` so
    // re-pinning never animates.
    let pinFrameId = 0;
    const keepPageScrollPinned = () => {
      if (Math.abs(window.scrollY - lockedScrollY) >= 0.5 || window.scrollX !== lockedScrollX) {
        window.scrollTo({ top: lockedScrollY, left: lockedScrollX, behavior: 'instant' });
      }
      pinFrameId = window.requestAnimationFrame(keepPageScrollPinned);
    };
    pinFrameId = window.requestAnimationFrame(keepPageScrollPinned);

    modalPageScrollLockState = {
      count: 0,
      stopPinning: () => window.cancelAnimationFrame(pinFrameId),
      previousBodyOverflow: document.body.style.overflow,
      previousDocumentOverflow: document.documentElement.style.overflow,
    };
  }

  const lockState = modalPageScrollLockState;
  lockState.count += 1;
  document.documentElement.style.overflow = 'hidden';
  document.body.style.overflow = 'hidden';

  let released = false;

  return () => {
    if (released || modalPageScrollLockState !== lockState) return;
    released = true;
    lockState.count = Math.max(0, lockState.count - 1);

    if (lockState.count > 0) {
      document.documentElement.style.overflow = 'hidden';
      document.body.style.overflow = 'hidden';
      return;
    }

    lockState.stopPinning();
    document.documentElement.style.overflow = lockState.previousDocumentOverflow;
    document.body.style.overflow = lockState.previousBodyOverflow;
    modalPageScrollLockState = null;
  };
}

export function lockModalPageScrollWithReplayGuard(cleanupRef: { current: DeferredModalCleanup | null }): () => void {
  const pendingCleanup = cleanupRef.current;

  if (pendingCleanup) {
    pendingCleanup.cancelled = true;
    cleanupRef.current = null;
    return pendingCleanup.restorePageScroll;
  }

  return lockModalPageScroll();
}

export function deferModalCleanup(
  cleanupRef: { current: DeferredModalCleanup | null },
  restorePageScroll: () => void,
  restoreFocus?: () => void,
) {
  const pendingCleanup: DeferredModalCleanup = {
    cancelled: false,
    restorePageScroll,
    restoreFocus,
  };

  if (cleanupRef.current) {
    cleanupRef.current.cancelled = true;
  }
  cleanupRef.current = pendingCleanup;

  queueMicrotask(() => {
    if (pendingCleanup.cancelled || cleanupRef.current !== pendingCleanup) return;
    cleanupRef.current = null;
    restorePageScroll();
    restoreFocus?.();
  });
}
