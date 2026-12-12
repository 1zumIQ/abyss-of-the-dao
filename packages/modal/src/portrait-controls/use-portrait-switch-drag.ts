'use client';

import { useEffect, useRef, useState } from 'react';

/** Distance the finger must travel before a tap turns into a drag. */
const PORTRAIT_SWITCH_DRAG_THRESHOLD_PX = 10;
/** Flick speed (px/ms) that moves exactly one segment even below half a pitch. */
const FLICK_VELOCITY_PX_PER_MS = 0.45;
/** Resistance applied when dragging past the first/last segment. */
const OVERDRAG_RESISTANCE = 0.32;

type ResolveTargetParams = {
  startIndex: number;
  count: number;
  deltaPx: number;
  pitchPx: number;
  velocityPxPerMs?: number;
};

/** Snap a released drag to the nearest segment, clamped to the track. */
export function resolvePortraitSwitchTarget({
  startIndex,
  count,
  deltaPx,
  pitchPx,
  velocityPxPerMs = 0,
}: ResolveTargetParams): number {
  if (count <= 1 || pitchPx <= 0) return startIndex;
  let target = Math.round(startIndex + deltaPx / pitchPx);
  if (target === startIndex && Math.abs(velocityPxPerMs) >= FLICK_VELOCITY_PX_PER_MS) {
    target = startIndex + Math.sign(velocityPxPerMs);
  }
  return Math.min(count - 1, Math.max(0, target));
}

function measureSegmentPitchPx(
  root: HTMLElement,
  segmentSelector: string,
  count: number,
  vertical: boolean,
): number {
  const segments = root.querySelectorAll(segmentSelector);
  if (segments.length > 1) {
    const firstRect = segments[0].getBoundingClientRect();
    const secondRect = segments[1].getBoundingClientRect();
    const pitch = vertical
      ? secondRect.top - firstRect.top
      : secondRect.left - firstRect.left;
    if (pitch > 0) return pitch;
  }
  const rootRect = root.getBoundingClientRect();
  const extent = vertical ? rootRect.height : rootRect.width;
  return extent > 0 && count > 0 ? extent / count : 0;
}

function touchPositionPx(touch: Touch, vertical: boolean): number {
  return vertical ? touch.clientY : touch.clientX;
}

type DragGesture = {
  startPositionPx: number;
  startTime: number;
  startIndex: number;
  pitchPx: number;
  vertical: boolean;
  dragging: boolean;
  lastDeltaPx: number;
  previewIndex: number | null;
};

type PendingDragFrame = {
  gesture: DragGesture;
  offsetPx: number;
  previewIndex: number;
};

type UsePortraitSwitchDragParams = {
  /** Selects the switch segments inside the root to measure the drag pitch. */
  segmentSelector: string;
  /** Controls inside the root whose touches stay taps and never start a drag. */
  ignoreSelector?: string;
  count: number;
  activeIndex: number;
  onIndexChange?: (index: number) => void;
  onPreviewIndexChange?: (index: number | null) => void;
  vertical?: boolean;
};

/**
 * Axis-aware touch drag with snap for the shared portrait switch pills.
 * Native listeners claim the gesture before a surrounding modal controller,
 * while visual updates are limited to one per animation frame.
 */
export function usePortraitSwitchDrag({
  segmentSelector,
  ignoreSelector,
  count,
  activeIndex,
  onIndexChange,
  onPreviewIndexChange,
  vertical = false,
}: UsePortraitSwitchDragParams) {
  const rootRef = useRef<HTMLElement | null>(null);
  const [{ isDragging, dragOffsetPx }, setDragState] = useState({
    isDragging: false,
    dragOffsetPx: 0,
  });
  const gestureRef = useRef<DragGesture | null>(null);
  const pendingFrameRef = useRef<PendingDragFrame | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const latestRef = useRef({
    segmentSelector,
    ignoreSelector,
    count,
    activeIndex,
    onIndexChange,
    onPreviewIndexChange,
    vertical,
  });

  useEffect(() => {
    latestRef.current = {
      segmentSelector,
      ignoreSelector,
      count,
      activeIndex,
      onIndexChange,
      onPreviewIndexChange,
      vertical,
    };
  }, [segmentSelector, ignoreSelector, count, activeIndex, onIndexChange, onPreviewIndexChange, vertical]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const publishPendingFrame = () => {
      const pendingFrame = pendingFrameRef.current;
      pendingFrameRef.current = null;
      if (!pendingFrame || gestureRef.current !== pendingFrame.gesture) return;

      setDragState((previous) => (
        previous.isDragging && previous.dragOffsetPx === pendingFrame.offsetPx
          ? previous
          : { isDragging: true, dragOffsetPx: pendingFrame.offsetPx }
      ));
      if (pendingFrame.previewIndex !== pendingFrame.gesture.previewIndex) {
        pendingFrame.gesture.previewIndex = pendingFrame.previewIndex;
        latestRef.current.onPreviewIndexChange?.(pendingFrame.previewIndex);
      }
    };

    const cancelPendingFrame = () => {
      if (animationFrameRef.current !== null) {
        window.cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = null;
      }
      pendingFrameRef.current = null;
    };

    const flushPendingFrame = () => {
      if (animationFrameRef.current !== null) {
        window.cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = null;
      }
      publishPendingFrame();
    };

    const schedulePendingFrame = (pendingFrame: PendingDragFrame) => {
      pendingFrameRef.current = pendingFrame;
      if (animationFrameRef.current !== null) return;
      animationFrameRef.current = window.requestAnimationFrame(() => {
        animationFrameRef.current = null;
        publishPendingFrame();
      });
    };

    const resetDragState = () => {
      setDragState((previous) => (
        previous.isDragging || previous.dragOffsetPx !== 0
          ? { isDragging: false, dragOffsetPx: 0 }
          : previous
      ));
    };

    const handleTouchStart = (event: TouchEvent) => {
      event.stopPropagation();
      const { ignoreSelector: ignored } = latestRef.current;
      if (ignored && event.target instanceof Element && event.target.closest(ignored)) {
        cancelPendingFrame();
        gestureRef.current = null;
        return;
      }
      if (event.touches.length !== 1) {
        cancelPendingFrame();
        gestureRef.current = null;
        resetDragState();
        latestRef.current.onPreviewIndexChange?.(null);
        return;
      }
      const touch = event.touches[0];
      const gestureVertical = latestRef.current.vertical;
      gestureRef.current = {
        startPositionPx: touchPositionPx(touch, gestureVertical),
        // Event time, not the clock: both ends of a gesture share the event timebase.
        startTime: event.timeStamp,
        startIndex: latestRef.current.activeIndex,
        pitchPx: measureSegmentPitchPx(
          root,
          latestRef.current.segmentSelector,
          latestRef.current.count,
          gestureVertical,
        ),
        vertical: gestureVertical,
        dragging: false,
        lastDeltaPx: 0,
        previewIndex: null,
      };
    };

    const handleTouchMove = (event: TouchEvent) => {
      event.stopPropagation();
      const gesture = gestureRef.current;
      if (!gesture || event.touches.length !== 1) return;
      const touch = event.touches[0];
      const positionPx = touchPositionPx(touch, gesture.vertical);
      const deltaPx = positionPx - gesture.startPositionPx;
      if (!gesture.dragging) {
        if (Math.abs(deltaPx) < PORTRAIT_SWITCH_DRAG_THRESHOLD_PX) return;
        gesture.dragging = true;
      }
      gesture.lastDeltaPx = deltaPx;
      if (event.cancelable) event.preventDefault();

      const segmentCount = latestRef.current.count;
      const minOffset = -gesture.startIndex * gesture.pitchPx;
      const maxOffset = (segmentCount - 1 - gesture.startIndex) * gesture.pitchPx;
      let offsetPx = deltaPx;
      if (offsetPx < minOffset) {
        offsetPx = minOffset + (offsetPx - minOffset) * OVERDRAG_RESISTANCE;
      } else if (offsetPx > maxOffset) {
        offsetPx = maxOffset + (offsetPx - maxOffset) * OVERDRAG_RESISTANCE;
      }

      const previewIndex = resolvePortraitSwitchTarget({
        startIndex: gesture.startIndex,
        count: segmentCount,
        deltaPx,
        pitchPx: gesture.pitchPx,
      });
      schedulePendingFrame({ gesture, offsetPx, previewIndex });
    };

    const finishGesture = (commit: boolean) => (event: TouchEvent) => {
      event.stopPropagation();
      const gesture = gestureRef.current;
      if (!gesture || !gesture.dragging) {
        cancelPendingFrame();
        gestureRef.current = null;
        resetDragState();
        return;
      }
      if (event.cancelable) event.preventDefault();
      if (commit) flushPendingFrame();
      else cancelPendingFrame();
      gestureRef.current = null;
      resetDragState();
      latestRef.current.onPreviewIndexChange?.(null);
      if (!commit) return;

      const durationMs = Math.max(1, event.timeStamp - gesture.startTime);
      const target = resolvePortraitSwitchTarget({
        startIndex: gesture.startIndex,
        count: latestRef.current.count,
        deltaPx: gesture.lastDeltaPx,
        pitchPx: gesture.pitchPx,
        velocityPxPerMs: gesture.lastDeltaPx / durationMs,
      });
      if (target !== gesture.startIndex) {
        latestRef.current.onIndexChange?.(target);
      }
    };

    const handleTouchEnd = finishGesture(true);
    const handleTouchCancel = finishGesture(false);

    root.addEventListener('touchstart', handleTouchStart, { passive: true });
    root.addEventListener('touchmove', handleTouchMove, { passive: false });
    root.addEventListener('touchend', handleTouchEnd, { passive: false });
    root.addEventListener('touchcancel', handleTouchCancel, { passive: true });
    return () => {
      root.removeEventListener('touchstart', handleTouchStart);
      root.removeEventListener('touchmove', handleTouchMove);
      root.removeEventListener('touchend', handleTouchEnd);
      root.removeEventListener('touchcancel', handleTouchCancel);
      cancelPendingFrame();
      latestRef.current.onPreviewIndexChange?.(null);
      gestureRef.current = null;
    };
  }, []);

  return { rootRef, isDragging, dragOffsetPx };
}

export function portraitSwitchThumbTransform(
  index: number,
  dragOffsetPx: number,
): string {
  return `translateX(calc(${index} * (var(--portrait-switch-button-size) + var(--portrait-switch-gap)) + ${dragOffsetPx}px))`;
}
