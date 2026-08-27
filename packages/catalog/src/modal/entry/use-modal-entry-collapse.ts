'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type UIEvent,
} from 'react';

import { isModalMediaTouchGestureClaimed } from '@daoyuan/catalog/modal/media';

const MODAL_ENTRY_MOBILE_QUERY = '(max-width: 40rem)';
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

const COLLAPSE_TRANSITION_MS = 700;
const COLLAPSE_SCROLL_EPSILON = 4;
const EXPAND_SCROLL_TOLERANCE = 2;
const TOUCH_DIRECTION_THRESHOLD = 10;
const EXPAND_TOUCH_PULL_DISTANCE = 15;

function getMobileEntryViewportSnapshot(): boolean {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia(MODAL_ENTRY_MOBILE_QUERY).matches;
}

function getMobileEntryViewportServerSnapshot(): boolean {
  return false;
}

function subscribeToMobileEntryViewport(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }
  const mediaQueryList = window.matchMedia(MODAL_ENTRY_MOBILE_QUERY);
  mediaQueryList.addEventListener('change', onStoreChange);
  return () => mediaQueryList.removeEventListener('change', onStoreChange);
}

function getTransitionDuration(): number {
  return typeof window.matchMedia === 'function'
    && window.matchMedia(REDUCED_MOTION_QUERY).matches
    ? 0
    : COLLAPSE_TRANSITION_MS;
}

/**
 * Mobile cover choreography for ModalEntryLayout: the expanded cover owns the
 * first screen; upward intent collapses it to a strip so the markdown body
 * takes over, and pulling down from the top restores the cover. Horizontal
 * image swipes stay owned by ModalMedia through its claimed-gesture channel.
 */
export function useModalEntryCollapse({ enabled }: { enabled: boolean }) {
  const dialogRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const transitionGuardRef = useRef(false);
  const transitionTimeoutRef = useRef<number | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const touchDirectionRef = useRef<'none' | 'horizontal' | 'vertical'>('none');
  const mobileViewportMatches = useSyncExternalStore(
    subscribeToMobileEntryViewport,
    getMobileEntryViewportSnapshot,
    getMobileEntryViewportServerSnapshot,
  );
  const isMobileViewport = enabled && mobileViewportMatches;

  const getSummaryAnchor = useCallback(() => {
    const summary = summaryRef.current;
    if (!summary) return 0;
    return summary.offsetTop + summary.offsetHeight;
  }, []);

  const snapContentToSummary = useCallback(() => {
    const content = contentRef.current;
    const anchor = getSummaryAnchor();
    if (!content || anchor <= 0) return;
    content.style.setProperty('--modal-entry-summary-anchor', `${anchor}px`);
    content.scrollTop = anchor;
  }, [getSummaryAnchor]);

  const snapContentToTop = useCallback(() => {
    const content = contentRef.current;
    if (content) content.scrollTop = 0;
  }, []);

  const beginTransition = useCallback((onComplete: () => void) => {
    transitionGuardRef.current = true;
    if (transitionTimeoutRef.current !== null) {
      window.clearTimeout(transitionTimeoutRef.current);
    }
    transitionTimeoutRef.current = window.setTimeout(() => {
      transitionGuardRef.current = false;
      transitionTimeoutRef.current = null;
      onComplete();
    }, getTransitionDuration());
  }, []);

  const collapse = useCallback(() => {
    if (!isMobileViewport || isCollapsed || transitionGuardRef.current) return;
    snapContentToSummary();
    setIsCollapsed(true);
    beginTransition(snapContentToSummary);
  }, [beginTransition, isCollapsed, isMobileViewport, snapContentToSummary]);

  const expand = useCallback(() => {
    if (!isMobileViewport || !isCollapsed || transitionGuardRef.current) return;
    snapContentToTop();
    setIsCollapsed(false);
    beginTransition(snapContentToTop);
  }, [beginTransition, isCollapsed, isMobileViewport, snapContentToTop]);

  const getCollapseThreshold = useCallback(() => {
    const content = contentRef.current;
    if (!content) return 15;
    return Math.max(15, getSummaryAnchor() - content.clientHeight);
  }, [getSummaryAnchor]);

  const hasReachedSummary = useCallback((scrollTop: number) => (
    scrollTop >= getCollapseThreshold() - COLLAPSE_SCROLL_EPSILON
  ), [getCollapseThreshold]);

  const moveExpandedContent = useCallback((deltaY: number) => {
    const content = contentRef.current;
    const anchor = getSummaryAnchor();
    if (!content || deltaY <= 0 || anchor <= 0) return false;
    content.scrollTop = Math.min(anchor, content.scrollTop + deltaY);
    if (hasReachedSummary(content.scrollTop)) collapse();
    return true;
  }, [collapse, getSummaryAnchor, hasReachedSummary]);

  const handleWheel = useCallback((event: WheelEvent) => {
    if (!isMobileViewport) return;
    if (transitionGuardRef.current) {
      if (event.cancelable) event.preventDefault();
      return;
    }
    if (!isCollapsed && moveExpandedContent(event.deltaY)) {
      if (event.cancelable) event.preventDefault();
      return;
    }
    if (isCollapsed && event.deltaY < 0) {
      const scrollTop = contentRef.current?.scrollTop ?? 0;
      if (scrollTop <= EXPAND_SCROLL_TOLERANCE
        || scrollTop + event.deltaY <= EXPAND_SCROLL_TOLERANCE) {
        expand();
        if (event.cancelable) event.preventDefault();
      }
    }
  }, [expand, isCollapsed, isMobileViewport, moveExpandedContent]);

  const handleTouchStart = useCallback((event: TouchEvent) => {
    if (!isMobileViewport) return;
    const touch = event.touches[0];
    if (!touch) return;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
    touchDirectionRef.current = 'none';
  }, [isMobileViewport]);

  const handleTouchMove = useCallback((event: TouchEvent) => {
    if (!isMobileViewport) return;
    if (isModalMediaTouchGestureClaimed(event)) {
      touchStartRef.current = null;
      touchDirectionRef.current = 'none';
      return;
    }
    const start = touchStartRef.current;
    const touch = event.touches[0];
    if (!start || !touch) return;

    const deltaX = touch.clientX - start.x;
    const deltaYScroll = start.y - touch.clientY;
    if (touchDirectionRef.current === 'none') {
      const absX = Math.abs(deltaX);
      const absY = Math.abs(deltaYScroll);
      if (absX <= TOUCH_DIRECTION_THRESHOLD && absY <= TOUCH_DIRECTION_THRESHOLD) return;
      touchDirectionRef.current = absX > absY ? 'horizontal' : 'vertical';
    }
    if (touchDirectionRef.current !== 'vertical') return;

    if (transitionGuardRef.current) {
      if (event.cancelable) event.preventDefault();
      return;
    }
    if (!isCollapsed && moveExpandedContent(deltaYScroll)) {
      if (event.cancelable) event.preventDefault();
      touchStartRef.current = { x: touch.clientX, y: touch.clientY };
      return;
    }
    if (isCollapsed && deltaYScroll < -EXPAND_TOUCH_PULL_DISTANCE) {
      const scrollTop = contentRef.current?.scrollTop ?? 0;
      if (scrollTop <= EXPAND_SCROLL_TOLERANCE
        || scrollTop + deltaYScroll <= EXPAND_SCROLL_TOLERANCE) {
        expand();
        if (event.cancelable) event.preventDefault();
        touchStartRef.current = { x: touch.clientX, y: touch.clientY };
      }
    }
  }, [expand, isCollapsed, isMobileViewport, moveExpandedContent]);

  const handleTouchEnd = useCallback((event: TouchEvent) => {
    if (isModalMediaTouchGestureClaimed(event) && event.cancelable) {
      event.preventDefault();
    }
    touchStartRef.current = null;
    touchDirectionRef.current = 'none';
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!enabled || !dialog) return undefined;
    dialog.addEventListener('touchstart', handleTouchStart, { passive: false });
    dialog.addEventListener('touchmove', handleTouchMove, { passive: false });
    dialog.addEventListener('touchend', handleTouchEnd, { passive: false });
    dialog.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      dialog.removeEventListener('touchstart', handleTouchStart);
      dialog.removeEventListener('touchmove', handleTouchMove);
      dialog.removeEventListener('touchend', handleTouchEnd);
      dialog.removeEventListener('wheel', handleWheel);
    };
  }, [enabled, handleTouchEnd, handleTouchMove, handleTouchStart, handleWheel]);

  useEffect(() => () => {
    if (transitionTimeoutRef.current !== null) {
      window.clearTimeout(transitionTimeoutRef.current);
    }
  }, []);

  const handleContentScroll = useCallback((event: UIEvent<HTMLDivElement>) => {
    if (!isMobileViewport || transitionGuardRef.current) return;
    const scrollTop = event.currentTarget.scrollTop;
    if (!isCollapsed) {
      if (hasReachedSummary(scrollTop)) collapse();
      return;
    }
    if (scrollTop <= EXPAND_SCROLL_TOLERANCE) expand();
  }, [collapse, expand, hasReachedSummary, isCollapsed, isMobileViewport]);

  return {
    dialogRef,
    contentRef,
    summaryRef,
    isMobileViewport,
    isCollapsed,
    collapse,
    handleContentScroll,
  };
}
