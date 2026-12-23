'use client';

import { useEffect, useRef } from 'react';

import { afterNextPaint } from './after-next-paint';

export type DeferredModalCleanup = {
  restorePageScroll: () => void;
};

type ModalPageScrollLockState = {
  cancelSettle?: () => void;
  count: number;
  repinPageScroll: () => void;
  stopPinning: () => void;
  previousBodyOverflow: string;
  previousDocumentOverflow: string;
};

type SavedPageStyles = {
  documentScrollBehavior: string;
  bodyMinHeight: string;
};

/** Short handoff window between route intent and the mounted modal frame. */
const MODAL_PAGE_SCROLL_PRIME_TTL_MS = 2_000;

let modalPageScrollLockState: ModalPageScrollLockState | null = null;
let savedPageStyles: SavedPageStyles | null = null;
let primedPageScroll: { x: number; y: number; at: number } | null = null;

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
  modalPageScrollLockState?.cancelSettle?.();
  if (modalPageScrollLockState) {
    modalPageScrollLockState.cancelSettle = undefined;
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
    document.documentElement.style.scrollBehavior = 'auto';
    document.body.style.minHeight = `${Math.ceil(lockedScrollY + window.innerHeight)}px`;

    const keepPageScrollPinned = () => {
      if (Math.abs(window.scrollY - lockedScrollY) >= 0.5 || window.scrollX !== lockedScrollX) {
        window.scrollTo({ top: lockedScrollY, left: lockedScrollX, behavior: 'instant' });
      }
    };
    window.addEventListener('scroll', keepPageScrollPinned, { capture: true, passive: true });
    keepPageScrollPinned();

    modalPageScrollLockState = {
      cancelSettle: undefined,
      count: 0,
      repinPageScroll: keepPageScrollPinned,
      stopPinning: () => {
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

    lockState.cancelSettle = afterNextPaint(() => {
      if (modalPageScrollLockState !== lockState || lockState.count > 0) return;
      lockState.repinPageScroll();

      lockState.cancelSettle = afterNextPaint(() => {
        if (modalPageScrollLockState !== lockState || lockState.count > 0) return;
        lockState.repinPageScroll();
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

export function lockModalPageScrollWithReplayGuard(
  cleanupRef: { current: DeferredModalCleanup | null },
): () => void {
  const pendingCleanup = cleanupRef.current;
  if (pendingCleanup) {
    cleanupRef.current = null;
    return pendingCleanup.restorePageScroll;
  }
  return lockModalPageScroll();
}

export function deferModalCleanup(
  cleanupRef: { current: DeferredModalCleanup | null },
  restorePageScroll: () => void,
  restoreFocus?: () => void,
): void {
  const pendingCleanup: DeferredModalCleanup = {
    restorePageScroll,
  };
  cleanupRef.current = pendingCleanup;

  queueMicrotask(() => {
    if (cleanupRef.current !== pendingCleanup) return;
    cleanupRef.current = null;
    restorePageScroll();
    restoreFocus?.();
  });
}

/**
 * Holds the page scroll for as long as a surface that is not a frame yet is
 * mounted, as a loading state is. The release waits for the end of the commit,
 * so the modal that replaces the surface takes the lock over without the page
 * moving in between.
 */
export function useModalPageScrollLock(): void {
  const cleanupRef = useRef<DeferredModalCleanup | null>(null);
  useEffect(() => {
    const restorePageScroll = lockModalPageScrollWithReplayGuard(cleanupRef);
    return () => deferModalCleanup(cleanupRef, restorePageScroll);
  }, []);
}
