export type DeferredModalCleanup = {
  cancelled: boolean;
  restorePageScroll: () => void;
  restoreFocus?: () => void;
};

type ModalPageScrollLockState = {
  count: number;
  keepPageScrollPinned: () => void;
  previousBodyOverflow: string;
  previousDocumentOverflow: string;
};

let modalPageScrollLockState: ModalPageScrollLockState | null = null;

export function lockModalPageScroll(): () => void {
  if (!modalPageScrollLockState) {
    const lockedScrollY = window.scrollY;
    let restoringScroll = false;

    function keepPageScrollPinned() {
      if (restoringScroll || Math.abs(window.scrollY - lockedScrollY) < 0.5) return;
      restoringScroll = true;
      window.scrollTo({ top: lockedScrollY, left: window.scrollX, behavior: 'auto' });
      queueMicrotask(() => {
        restoringScroll = false;
      });
    }

    modalPageScrollLockState = {
      count: 0,
      keepPageScrollPinned,
      previousBodyOverflow: document.body.style.overflow,
      previousDocumentOverflow: document.documentElement.style.overflow,
    };

    window.addEventListener('scroll', keepPageScrollPinned, { capture: true, passive: true });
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

    window.removeEventListener('scroll', lockState.keepPageScrollPinned, true);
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
