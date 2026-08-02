'use client';

import { afterNextPaint } from './after-next-paint';

export type DeferredModalCleanup = {
  cancelled: boolean;
  restorePageScroll: () => void;
  restoreFocus?: () => void;
};

type ModalPageScrollLockState = {
  cancelSettle?: () => void;
  count: number;
  stopPinning: () => void;
  previousBodyOverflow: string;
  previousDocumentOverflow: string;
};

type SavedPageStyles = {
  documentScrollBehavior: string;
  bodyMinHeight: string;
};

const MODAL_PAGE_SCROLL_PRIME_TTL_MS = 2_000;

let modalPageScrollLockState: ModalPageScrollLockState | null = null;
let savedPageStyles: SavedPageStyles | null = null;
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
  // Loading and resolved modal shells can replace one another across separate
  // commits. Reuse the same lock when that happens before the settled frame.
  modalPageScrollLockState?.cancelSettle?.();
  if (modalPageScrollLockState) {
    modalPageScrollLockState.cancelSettle = undefined;
    // The retained lock already owns the current offset; do not leak a fresh
    // prime into a later, unrelated modal session.
    consumePrimedPageScroll();
  }

  if (!modalPageScrollLockState) {
    const primed = consumePrimedPageScroll();
    const lockedScrollY = primed?.y ?? window.scrollY;
    const lockedScrollX = primed?.x ?? window.scrollX;

    savedPageStyles ??= {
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
    // - `overflow: clip` suppresses scroll overflow without creating a new
    //   scroll container, preserving the page's sticky header and directory;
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
      cancelSettle: undefined,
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
  document.documentElement.style.overflow = 'clip';
  document.body.style.overflow = 'clip';

  let released = false;

  return () => {
    if (released || modalPageScrollLockState !== lockState) return;
    released = true;
    lockState.count = Math.max(0, lockState.count - 1);

    if (lockState.count > 0) {
      document.documentElement.style.overflow = 'clip';
      document.body.style.overflow = 'clip';
      return;
    }

    // Keep the lock through the background paint and the following router
    // restore paint. vinext reconciles the parallel slot first, then can replay
    // its saved scroll position on the next paint; releasing between those two
    // phases exposes a one-pixel/page flash.
    lockState.cancelSettle = afterNextPaint(() => {
      if (modalPageScrollLockState !== lockState || lockState.count > 0) return;

      lockState.cancelSettle = afterNextPaint(() => {
        if (modalPageScrollLockState !== lockState || lockState.count > 0) return;

        lockState.stopPinning();
        document.documentElement.style.overflow = lockState.previousDocumentOverflow;
        document.body.style.overflow = lockState.previousBodyOverflow;
        if (savedPageStyles) {
          document.documentElement.style.scrollBehavior = savedPageStyles.documentScrollBehavior;
          document.body.style.minHeight = savedPageStyles.bodyMinHeight;
          savedPageStyles = null;
        }
        modalPageScrollLockState = null;
      });
    });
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
