'use client';

import { useEffect, useRef, type RefObject } from 'react';
import { shouldDeferModalEscapeToOverlay } from '@daoyuan/catalog/terms/popover';
import {
  deferModalCleanup,
  lockModalPageScrollWithReplayGuard,
  type DeferredModalCleanup,
} from './modal-page-scroll-lock';

const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

export function focusWithoutPageScroll(element: HTMLElement | null) {
  if (!element) return;

  try {
    element.focus({ preventScroll: true });
  } catch {
    element.focus();
  }
}

function isHiddenFromModalFocus(element: HTMLElement): boolean {
  return Boolean(element.closest('[aria-hidden="true"], [inert]'));
}

export type UseModalFocusContainmentOptions = {
  /** Container whose focusable descendants participate in the Tab cycle. */
  scopeRef: RefObject<HTMLElement | null>;
  /** The role="dialog" element; focusable for programmatic focus but excluded from cycle endpoints. */
  dialogRef: RefObject<HTMLElement | null>;
  /** Element that receives focus when the modal opens (typically the close button). */
  initialFocusRef: RefObject<HTMLElement | null>;
  /** Set false while the opening is cancelled so no scroll lock or listener is installed. */
  enabled: boolean;
  /** Escape handler, invoked after the term-popover defer guard and preventDefault. */
  onEscape: () => void;
  /** Live scope override for a surface stacked above the modal (e.g. an image preview). */
  getScopeOverride?: () => HTMLElement | null;
};

/**
 * Locks page scroll, moves focus into the modal, cycles Tab within the focus
 * scope, and restores the opener's focus on close. Restore work is deferred
 * through the shared cleanup slot so route-driven remounts can replay it.
 */
export function useModalFocusContainment({
  scopeRef,
  dialogRef,
  initialFocusRef,
  enabled,
  onEscape,
  getScopeOverride,
}: UseModalFocusContainmentOptions): void {
  const cleanupRef = useRef<DeferredModalCleanup | null>(null);
  const onEscapeRef = useRef(onEscape);
  const getScopeOverrideRef = useRef(getScopeOverride);

  useEffect(() => {
    onEscapeRef.current = onEscape;
    getScopeOverrideRef.current = getScopeOverride;
  });

  useEffect(() => {
    if (!enabled) return undefined;

    const priorFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const restorePageScroll = lockModalPageScrollWithReplayGuard(cleanupRef);

    focusWithoutPageScroll(initialFocusRef.current);

    function activeScope(): HTMLElement | null {
      return getScopeOverrideRef.current?.() ?? scopeRef.current;
    }

    function focusableElements(): HTMLElement[] {
      const scope = activeScope();
      if (!scope) return [];
      return Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
        .filter((element) => (
          element.tabIndex >= 0
          && element !== dialogRef.current
          && !isHiddenFromModalFocus(element)
        ));
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        if (shouldDeferModalEscapeToOverlay(event)) return;
        event.preventDefault();
        onEscapeRef.current();
        return;
      }

      if (event.key !== 'Tab') return;

      const focusable = focusableElements();
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;

      const activeElement = document.activeElement;
      if (!activeScope()?.contains(activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      deferModalCleanup(cleanupRef, restorePageScroll, () => focusWithoutPageScroll(priorFocus));
    };
  }, [dialogRef, enabled, initialFocusRef, scopeRef]);
}
