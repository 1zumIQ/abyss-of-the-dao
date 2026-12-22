'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import * as Effect from 'effect/Effect';

import { useTimerSlot } from '@daoyuan/effect-kit/react';
import { fork } from '@daoyuan/effect-kit/run';
import { syncModalSummaryHeight } from '@daoyuan/modal/layout';
import { isModalMediaTouchGestureClaimed } from '@daoyuan/modal/media';
import { prefersReducedMotion } from '@daoyuan/ui/reduced-motion';
import { animateCoverMotion, captureCoverLayout, ignoreCancelledMotion, type CoverLayout } from './cover-motion';

/** Where the detail modal takes its phone layout. */
export const MOBILE_MODAL_QUERY = '(max-width: 45rem)';
const MOBILE_MODAL_FALLBACK_MAX_WIDTH = 45 * 16;
const COVER_TRANSITION_MS = 180;
const COLLAPSE_SCROLL_EPSILON = 4;
const EXPAND_SCROLL_TOLERANCE = 2;
const WHEEL_GESTURE_IDLE_MS = 120;
const TOUCH_DIRECTION_THRESHOLD = 10;
const EXPAND_TOUCH_PULL_DISTANCE = 15;

/**
 * The axis a touch on the modal settled on, or null while it has barely moved.
 * The cover takes a vertical one and an app's card swipe a horizontal one, so
 * both read this: a single gesture never does both.
 */
export function modalTouchDirection(deltaX: number, deltaY: number): 'horizontal' | 'vertical' | null {
  const absX = Math.abs(deltaX);
  const absY = Math.abs(deltaY);
  if (absX <= TOUCH_DIRECTION_THRESHOLD && absY <= TOUCH_DIRECTION_THRESHOLD) return null;
  return absX > absY ? 'horizontal' : 'vertical';
}

export type ModalVerticalCoverMode = 'expanded' | 'compact';
export type ModalVerticalCoverPhase =
  | 'expanded'
  | 'collapsing'
  | 'compact'
  | 'expanding';

export type UseModalVerticalCoverOptions = {
  enabled: boolean;
  /** Extend the shared cover lifecycle to a desktop top-media composition. */
  desktopEnabled?: boolean;
  /** Stable entry identity. Changing it restores the first-screen cover. */
  resetKey: string;
  onModeChange?(mode: ModalVerticalCoverMode): void;
};

function getMobileModalMediaQueryList(): MediaQueryList | undefined {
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

function subscribeToModalVerticalCoverViewport(
  onStoreChange: () => void,
): () => void {
  const mediaQueryList = getMobileModalMediaQueryList();
  if (!mediaQueryList) {
    if (typeof window === 'undefined') return () => {};
    window.addEventListener('resize', onStoreChange);
    return () => window.removeEventListener('resize', onStoreChange);
  }

  mediaQueryList.addEventListener('change', onStoreChange);
  return () => mediaQueryList.removeEventListener('change', onStoreChange);
}

function getModalVerticalCoverServerSnapshot(): boolean {
  return false;
}

/**
 * Owns the mobile cover's vertical lifecycle. Media controls retain horizontal
 * image gestures; consumers retain routing and any horizontal card navigation.
 */
export function useModalVerticalCover({
  enabled,
  desktopEnabled = false,
  resetKey,
  onModeChange,
}: UseModalVerticalCoverOptions) {
  const dialogRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const cueRef = useRef<HTMLButtonElement>(null);
  const [phase, setPhase] = useState<ModalVerticalCoverPhase>('expanded');
  const phaseRef = useRef<ModalVerticalCoverPhase>('expanded');
  const modeRef = useRef<ModalVerticalCoverMode>('expanded');
  const anchorRef = useRef(0);
  const expandedIntentRef = useRef(0);
  const coverBoundsRef = useRef<CoverLayout | null>(null);
  const coverAnimationRef = useRef<ReturnType<typeof animateCoverMotion> | null>(null);
  const layoutFrameRef = useRef<number | null>(null);
  const wheelGestureRef = useRef<{
    direction: -1 | 1;
    startScrollTop: number;
  } | null>(null);
  const wheelGestureIdle = useTimerSlot();
  const touchStartRef = useRef<{
    x: number;
    y: number;
    scrollTop: number;
  } | null>(null);
  const touchDirectionRef = useRef<'none' | 'horizontal' | 'vertical'>('none');
  const previousResetKeyRef = useRef(resetKey);
  const onModeChangeRef = useRef(onModeChange);
  onModeChangeRef.current = onModeChange;

  const isMobileViewport = useSyncExternalStore(
    subscribeToModalVerticalCoverViewport,
    isMobileModalViewport,
    getModalVerticalCoverServerSnapshot,
  );
  const isCoverViewport = enabled && (isMobileViewport || desktopEnabled);

  const updatePhase = useCallback((nextPhase: ModalVerticalCoverPhase) => {
    phaseRef.current = nextPhase;
    setPhase(nextPhase);
  }, []);

  const measureSummaryAnchor = useCallback(() => {
    const summary = summaryRef.current;
    const dialog = dialogRef.current;
    if (!summary || !dialog) return 0;
    const anchor = summary.offsetTop + syncModalSummaryHeight(dialog, summary);
    anchorRef.current = anchor;
    return anchor;
  }, []);

  const writeSummaryAnchor = useCallback(() => {
    const content = contentRef.current;
    const anchor = measureSummaryAnchor();
    if (!content || anchor <= 0) return 0;
    content.style.setProperty('--modal-cover-summary-anchor', `${anchor}px`);
    return anchor;
  }, [measureSummaryAnchor]);

  const snapToCompactAnchor = useCallback((force = false) => {
    const content = contentRef.current;
    const anchor = writeSummaryAnchor();
    if (!content || anchor <= 0) return;
    if (!force && content.scrollTop > anchor) return;
    content.scrollTop = anchor;
  }, [writeSummaryAnchor]);

  const snapToExpandedAnchor = useCallback(() => {
    expandedIntentRef.current = 0;
    const content = contentRef.current;
    if (content) content.scrollTop = 0;
  }, []);

  const syncCurrentLayout = useCallback((force = false) => {
    if (!isCoverViewport) return;
    if (modeRef.current === 'compact') {
      snapToCompactAnchor(force);
    } else if (force) {
      snapToExpandedAnchor();
    } else {
      writeSummaryAnchor();
    }
  }, [isCoverViewport, snapToCompactAnchor, snapToExpandedAnchor, writeSummaryAnchor]);

  const scheduleLayoutSync = useCallback((force = false) => {
    if (typeof window === 'undefined') return;
    if (typeof window.requestAnimationFrame !== 'function') {
      syncCurrentLayout(force);
      return;
    }
    if (layoutFrameRef.current !== null) {
      window.cancelAnimationFrame(layoutFrameRef.current);
    }
    layoutFrameRef.current = window.requestAnimationFrame(() => {
      layoutFrameRef.current = null;
      syncCurrentLayout(force);
    });
  }, [syncCurrentLayout]);

  const clearTransition = useCallback(() => {
    coverAnimationRef.current?.cancel();
    coverAnimationRef.current = null;
  }, []);

  const requestLayoutSync = useCallback(() => {
    // Image proportions can change while the cover is moving. Its sampled
    // transforms describe the previous geometry; settle before syncing the
    // new layout so the frame, image and controls cannot diverge.
    if (coverAnimationRef.current) {
      clearTransition();
      updatePhase(modeRef.current);
    }
    expandedIntentRef.current = 0;
    syncCurrentLayout(true);
    scheduleLayoutSync(true);
  }, [clearTransition, scheduleLayoutSync, syncCurrentLayout, updatePhase]);

  const resetWheelGesture = useCallback(() => {
    wheelGestureIdle.clear();
    wheelGestureRef.current = null;
  }, [wheelGestureIdle]);

  const trackWheelGesture = useCallback((scrollTop: number, deltaY: number) => {
    const direction = deltaY < 0 ? -1 : 1;
    if (wheelGestureRef.current?.direction !== direction) {
      wheelGestureRef.current = { direction, startScrollTop: scrollTop };
    }
    wheelGestureIdle.arm(WHEEL_GESTURE_IDLE_MS, () => {
      wheelGestureRef.current = null;
    });
    return wheelGestureRef.current.startScrollTop;
  }, [wheelGestureIdle]);

  const focusDialogBeforeHidingContent = useCallback((mode: ModalVerticalCoverMode) => {
    const activeElement = document.activeElement;
    if (!(activeElement instanceof HTMLElement)) return;

    const shouldMoveFocus = mode === 'compact'
      ? summaryRef.current?.contains(activeElement)
        || activeElement === cueRef.current
      : bodyRef.current?.contains(activeElement);
    if (!shouldMoveFocus) return;

    try {
      dialogRef.current?.focus({ preventScroll: true });
    } catch {
      dialogRef.current?.focus();
    }
  }, []);

  const changeMode = useCallback((mode: ModalVerticalCoverMode) => {
    if (!isCoverViewport || modeRef.current === mode) {
      return;
    }

    resetWheelGesture();
    focusDialogBeforeHidingContent(mode);
    coverBoundsRef.current = dialogRef.current ? captureCoverLayout(dialogRef.current) : null;
    clearTransition();
    modeRef.current = mode;
    onModeChangeRef.current?.(mode);
    expandedIntentRef.current = 0;
    updatePhase(mode === 'compact' ? 'collapsing' : 'expanding');
  }, [clearTransition, focusDialogBeforeHidingContent, isCoverViewport, resetWheelGesture, updatePhase]);

  const collapse = useCallback(() => changeMode('compact'), [changeMode]);
  const expand = useCallback(() => changeMode('expanded'), [changeMode]);

  const getSummaryOverflow = useCallback(() => {
    const content = contentRef.current;
    if (!content) return 0;
    const anchor = anchorRef.current || measureSummaryAnchor();
    return Math.max(0, anchor - content.clientHeight);
  }, [measureSummaryAnchor]);

  const hasReachedCompactAnchor = useCallback((scrollTop: number) => (
    scrollTop >= Math.max(15, getSummaryOverflow()) - COLLAPSE_SCROLL_EPSILON
  ), [getSummaryOverflow]);

  const moveExpandedContent = useCallback((deltaY: number, gestureStartScrollTop: number) => {
    const content = contentRef.current;
    const anchor = anchorRef.current || measureSummaryAnchor();
    if (!content || deltaY === 0 || anchor <= 0) return false;
    const previousProgress = Math.max(content.scrollTop, expandedIntentRef.current);
    const summaryOverflow = getSummaryOverflow();
    // A gesture that starts within a long summary only reads that summary.
    // Its trailing wheel/touch events stop at the end; a new gesture may reveal the body.
    const isReadingSummary = content.scrollHeight > content.clientHeight
      && summaryOverflow > 0 && gestureStartScrollTop < summaryOverflow;
    const progress = Math.min(
      isReadingSummary ? summaryOverflow : anchor,
      Math.max(0, previousProgress + deltaY),
    );
    expandedIntentRef.current = progress;
    content.scrollTop = progress;
    if (!isReadingSummary && deltaY > 0 && hasReachedCompactAnchor(progress)) collapse();
    return deltaY > 0 || progress !== previousProgress;
  }, [collapse, getSummaryOverflow, hasReachedCompactAnchor, measureSummaryAnchor]);

  const handleWheel = useCallback((event: WheelEvent) => {
    if (!isCoverViewport) return;
    const scrollTop = contentRef.current?.scrollTop ?? 0;
    const gestureStartScrollTop = event.deltaY === 0
      ? scrollTop
      : trackWheelGesture(scrollTop, event.deltaY);
    if (modeRef.current === 'expanded' && moveExpandedContent(event.deltaY, gestureStartScrollTop)) {
      if (event.cancelable) event.preventDefault();
      return;
    }
    if (modeRef.current === 'compact' && event.deltaY !== 0) {
      // Compact reading starts after the summary, rather than at scrollTop 0.
      const readingStart = anchorRef.current + EXPAND_SCROLL_TOLERANCE;
      if (
        event.deltaY < 0
        && scrollTop <= readingStart
        && gestureStartScrollTop <= readingStart
      ) {
        expand();
        if (event.cancelable) event.preventDefault();
      }
    }
  }, [expand, isCoverViewport, moveExpandedContent, trackWheelGesture]);

  const handleTouchStart = useCallback((event: TouchEvent) => {
    if (!isCoverViewport) return;
    const touch = event.touches[0];
    if (!touch) return;
    touchStartRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      scrollTop: contentRef.current?.scrollTop ?? 0,
    };
    touchDirectionRef.current = 'none';
  }, [isCoverViewport]);

  const handleTouchMove = useCallback((event: TouchEvent) => {
    if (!isCoverViewport) return;
    if (isModalMediaTouchGestureClaimed(event)) {
      touchStartRef.current = null;
      touchDirectionRef.current = 'none';
      return;
    }

    const start = touchStartRef.current;
    const touch = event.touches[0];
    if (!start || !touch) return;
    const deltaX = touch.clientX - start.x;
    const deltaY = start.y - touch.clientY;

    if (touchDirectionRef.current === 'none') {
      const direction = modalTouchDirection(deltaX, deltaY);
      if (direction === null) return;
      touchDirectionRef.current = direction;
    }
    if (touchDirectionRef.current !== 'vertical') return;

    if (modeRef.current === 'expanded' && moveExpandedContent(deltaY, start.scrollTop)) {
      if (event.cancelable) event.preventDefault();
      touchStartRef.current = {
        x: touch.clientX,
        y: touch.clientY,
        scrollTop: modeRef.current === 'expanded' ? start.scrollTop : contentRef.current?.scrollTop ?? 0,
      };
      return;
    }
    if (
      modeRef.current === 'compact'
      && start.scrollTop <= anchorRef.current + EXPAND_SCROLL_TOLERANCE
      && deltaY < -EXPAND_TOUCH_PULL_DISTANCE
    ) {
      expand();
      if (event.cancelable) event.preventDefault();
      touchStartRef.current = {
        x: touch.clientX,
        y: touch.clientY,
        scrollTop: contentRef.current?.scrollTop ?? 0,
      };
    }
  }, [expand, isCoverViewport, moveExpandedContent]);

  const handleTouchEnd = useCallback((event: TouchEvent) => {
    if (isModalMediaTouchGestureClaimed(event) && event.cancelable) {
      event.preventDefault();
    }
    touchStartRef.current = null;
    touchDirectionRef.current = 'none';
  }, []);

  const handleScroll = useCallback((event: Event) => {
    if (!isCoverViewport) return;
    const content = event.currentTarget;
    if (!(content instanceof HTMLDivElement)) return;
    if (modeRef.current === 'expanded') {
      expandedIntentRef.current = content.scrollTop;
      // Native/programmatic scrolling of oversized metadata is reading, not
      // an instruction to skip it. Wheel/touch origins own the next-gesture handoff.
      if (
        (content.scrollHeight <= content.clientHeight || getSummaryOverflow() === 0)
        && hasReachedCompactAnchor(content.scrollTop)
      ) collapse();
      return;
    }
  }, [collapse, getSummaryOverflow, hasReachedCompactAnchor, isCoverViewport]);

  useEffect(() => {
    const dialog = dialogRef.current;
    const content = contentRef.current;
    if (!enabled || !dialog || !content) return undefined;
    dialog.addEventListener('touchstart', handleTouchStart, { passive: false });
    dialog.addEventListener('touchmove', handleTouchMove, { passive: false });
    dialog.addEventListener('touchend', handleTouchEnd, { passive: false });
    dialog.addEventListener('wheel', handleWheel, { passive: false });
    content.addEventListener('scroll', handleScroll);
    return () => {
      dialog.removeEventListener('touchstart', handleTouchStart);
      dialog.removeEventListener('touchmove', handleTouchMove);
      dialog.removeEventListener('touchend', handleTouchEnd);
      dialog.removeEventListener('wheel', handleWheel);
      content.removeEventListener('scroll', handleScroll);
    };
  }, [enabled, handleScroll, handleTouchEnd, handleTouchMove, handleTouchStart, handleWheel]);

  useLayoutEffect(() => {
    if (!isCoverViewport) return undefined;
    const summary = summaryRef.current;
    if (!summary) return undefined;

    const measure = () => syncCurrentLayout(false);
    measure();
    const observer = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(measure);
    observer?.observe(summary);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [isCoverViewport, resetKey, syncCurrentLayout]);

  useLayoutEffect(() => {
    if (previousResetKeyRef.current === resetKey) return;
    previousResetKeyRef.current = resetKey;
    clearTransition();
    resetWheelGesture();
    modeRef.current = 'expanded';
    updatePhase('expanded');
    snapToExpandedAnchor();
    scheduleLayoutSync(true);
  }, [clearTransition, resetKey, resetWheelGesture, scheduleLayoutSync, snapToExpandedAnchor, updatePhase]);

  useEffect(() => {
    if (isCoverViewport) return;
    clearTransition();
    resetWheelGesture();
    modeRef.current = 'expanded';
    anchorRef.current = 0;
    touchStartRef.current = null;
    touchDirectionRef.current = 'none';
    contentRef.current?.style.removeProperty('--modal-cover-summary-anchor');
    if (phaseRef.current !== 'expanded') updatePhase('expanded');
    snapToExpandedAnchor();
  }, [clearTransition, isCoverViewport, resetWheelGesture, snapToExpandedAnchor, updatePhase]);

  useEffect(() => () => {
    clearTransition();
    resetWheelGesture();
    if (layoutFrameRef.current !== null) {
      if (typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(layoutFrameRef.current);
      }
    }
  }, [clearTransition, resetWheelGesture]);

  const isCollapsed = phase === 'collapsing' || phase === 'compact';
  useLayoutEffect(() => {
    // Commit the compact DOM before measuring: removing the reveal action can
    // change summary height. A rAF scheduled by the native input may run earlier.
    if (!isCoverViewport) return;
    const previous = coverBoundsRef.current;
    const dialog = dialogRef.current;
    if (!previous || !dialog) return;
    if (isCollapsed) snapToCompactAnchor(true);
    else {
      writeSummaryAnchor();
      snapToExpandedAnchor();
    }
    coverBoundsRef.current = null;
    const mode = modeRef.current;
    if (prefersReducedMotion() || typeof dialog.animate !== 'function') {
      updatePhase(mode);
      return;
    }
    const animation = animateCoverMotion(dialog, previous, COVER_TRANSITION_MS);
    coverAnimationRef.current = animation;
    fork(ignoreCancelledMotion(animation.finished.pipe(Effect.andThen(Effect.sync(() => {
      if (coverAnimationRef.current !== animation) return;
      coverAnimationRef.current = null;
      updatePhase(mode);
    })))));
  }, [isCollapsed, isCoverViewport, phase, snapToCompactAnchor, snapToExpandedAnchor, updatePhase, writeSummaryAnchor]);

  const isCollapsing = phase === 'collapsing';
  const isExpanding = phase === 'expanding';

  return {
    dialogRef,
    contentRef,
    summaryRef,
    bodyRef,
    cueRef,
    phase,
    isMobileViewport,
    isCoverViewport,
    isCollapsed,
    isCollapsing,
    isExpanding,
    isBodyHidden: isCoverViewport && !isCollapsed,
    collapse,
    requestLayoutSync,
  } as const;
}
