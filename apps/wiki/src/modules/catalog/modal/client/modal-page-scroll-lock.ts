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

type SavedSettlePageStyles = {
  documentScrollBehavior: string;
  bodyMinHeight: string;
};

const MODAL_PAGE_SCROLL_PRIME_TTL_MS = 2_000;
const MODAL_PAGE_SCROLL_SETTLE_MS = 400;

let modalPageScrollLockState: ModalPageScrollLockState | null = null;
let savedSettlePageStyles: SavedSettlePageStyles | null = null;
let settleTimeoutId: number | null = null;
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

function cancelPendingSettle(): void {
  if (settleTimeoutId === null) return;
  window.clearTimeout(settleTimeoutId);
  settleTimeoutId = null;
}

export function lockModalPageScroll(): () => void {
  // A new lock supersedes a pending settle; the saved styles captured before
  // the first lock remain the restore target.
  cancelPendingSettle();

  if (!modalPageScrollLockState) {
    const primed = consumePrimedPageScroll();
    const lockedScrollY = primed?.y ?? window.scrollY;
    const lockedScrollX = primed?.x ?? window.scrollX;

    savedSettlePageStyles ??= {
      documentScrollBehavior: document.documentElement.style.scrollBehavior,
      bodyMinHeight: document.body.style.minHeight,
    };

    // Route commits can transiently detach the background page, collapsing the
    // document and letting the browser clamp the scroll offset; an
    // asynchronous scroll restore would then animate from the clamped offset
    // back to the locked one. Neutralize both while locked:
    // - `min-height` keeps the collapsed document tall enough to hold the
    //   locked offset, so the browser never clamps it;
    // - `scroll-behavior: auto` overrides the global smooth CSS, so router
    //   scroll restores and re-pins never animate;
    // - re-pinning on scroll events and on every frame absorbs any residual
    //   movement before it can paint.
    document.documentElement.style.scrollBehavior = 'auto';
    document.body.style.minHeight = `${Math.ceil(lockedScrollY + window.innerHeight)}px`;

    const keepPageScrollPinned = () => {
      if (Math.abs(window.scrollY - lockedScrollY) >= 0.5 || window.scrollX !== lockedScrollX) {
        window.scrollTo({ top: lockedScrollY, left: lockedScrollX, behavior: 'instant' });
      }
    };
    const keepPageScrollPinnedEveryFrame = () => {
      keepPageScrollPinned();
      pinFrameId = window.requestAnimationFrame(keepPageScrollPinnedEveryFrame);
    };
    let pinFrameId = window.requestAnimationFrame(keepPageScrollPinnedEveryFrame);
    window.addEventListener('scroll', keepPageScrollPinned, { capture: true, passive: true });

    modalPageScrollLockState = {
      count: 0,
      stopPinning: () => {
        window.cancelAnimationFrame(pinFrameId);
        window.removeEventListener('scroll', keepPageScrollPinned, true);
      },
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

    // Settle window: the close commit can still swap the background node and
    // restore scroll asynchronously after this unlock. Keep restores instant
    // and the document tall enough for one more beat so neither can clamp or
    // animate visibly, then hand the original styles back.
    cancelPendingSettle();
    settleTimeoutId = window.setTimeout(() => {
      settleTimeoutId = null;
      if (!savedSettlePageStyles) return;
      document.documentElement.style.scrollBehavior = savedSettlePageStyles.documentScrollBehavior;
      document.body.style.minHeight = savedSettlePageStyles.bodyMinHeight;
      savedSettlePageStyles = null;
    }, MODAL_PAGE_SCROLL_SETTLE_MS);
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
