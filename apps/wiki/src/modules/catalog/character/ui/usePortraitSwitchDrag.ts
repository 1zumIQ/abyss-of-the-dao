'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Axis-aware touch-drag with snap for the portrait switch pills.
 *
 * The character modal installs native touch listeners on the dialog to drive
 * card swipe and collapse gestures, so this hook uses native element-level
 * listeners with `stopPropagation` (React-level handlers would run too late)
 * and prevents the default once a drag is recognized, which also suppresses
 * the trailing synthetic click.
 */

const SEGMENT_SELECTOR = '.c-portrait-switch__button';

/** Distance the finger must travel before a tap turns into a drag. */
export const PORTRAIT_SWITCH_DRAG_THRESHOLD_PX = 10;
/** Flick speed (px/ms) that moves exactly one segment even below half a pitch. */
const FLICK_VELOCITY_PX_PER_MS = 0.45;
/** Resistance applied when dragging past the first/last segment. */
const OVERDRAG_RESISTANCE = 0.32;

export type PortraitSwitchOrientation = 'horizontal' | 'vertical';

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
  count: number,
  orientation: PortraitSwitchOrientation,
): number {
  const segments = root.querySelectorAll(SEGMENT_SELECTOR);
  if (segments.length > 1) {
    const firstRect = segments[0].getBoundingClientRect();
    const secondRect = segments[1].getBoundingClientRect();
    const pitch = orientation === 'vertical'
      ? secondRect.top - firstRect.top
      : secondRect.left - firstRect.left;
    if (pitch > 0) return pitch;
  }
  const rootRect = root.getBoundingClientRect();
  const extent = orientation === 'vertical' ? rootRect.height : rootRect.width;
  return extent > 0 && count > 0 ? extent / count : 0;
}

type DragGesture = {
  startPositionPx: number;
  startTime: number;
  startIndex: number;
  pitchPx: number;
  orientation: PortraitSwitchOrientation;
  dragging: boolean;
  lastDeltaPx: number;
  previewIndex: number | null;
};

type UsePortraitSwitchDragParams = {
  count: number;
  activeIndex: number;
  onIndexChange?: (index: number) => void;
  onPreviewIndexChange?: (index: number | null) => void;
  orientation?: PortraitSwitchOrientation;
};

export function usePortraitSwitchDrag({
  count,
  activeIndex,
  onIndexChange,
  onPreviewIndexChange,
  orientation = 'horizontal',
}: UsePortraitSwitchDragParams) {
  const rootRef = useRef<HTMLElement | null>(null);
  const [{ isDragging, dragOffsetPx }, setDragState] = useState({
    isDragging: false,
    dragOffsetPx: 0,
  });
  const gestureRef = useRef<DragGesture | null>(null);
  const latestRef = useRef({
    count,
    activeIndex,
    onIndexChange,
    onPreviewIndexChange,
    orientation,
  });

  useEffect(() => {
    latestRef.current = {
      count,
      activeIndex,
      onIndexChange,
      onPreviewIndexChange,
      orientation,
    };
  }, [count, activeIndex, onIndexChange, onPreviewIndexChange, orientation]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const resetDragState = () => {
      setDragState((previous) =>
        previous.isDragging || previous.dragOffsetPx !== 0
          ? { isDragging: false, dragOffsetPx: 0 }
          : previous,
      );
    };

    const handleTouchStart = (event: TouchEvent) => {
      // Keep the modal card swipe / collapse gestures out of the switch.
      event.stopPropagation();
      if (event.touches.length !== 1) {
        gestureRef.current = null;
        resetDragState();
        latestRef.current.onPreviewIndexChange?.(null);
        return;
      }
      const touch = event.touches[0];
      const gestureOrientation = latestRef.current.orientation;
      gestureRef.current = {
        startPositionPx: gestureOrientation === 'vertical' ? touch.clientY : touch.clientX,
        startTime: performance.now(),
        startIndex: latestRef.current.activeIndex,
        pitchPx: measureSegmentPitchPx(
          root,
          latestRef.current.count,
          gestureOrientation,
        ),
        orientation: gestureOrientation,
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
      const positionPx = gesture.orientation === 'vertical' ? touch.clientY : touch.clientX;
      const deltaPx = positionPx - gesture.startPositionPx;
      if (!gesture.dragging) {
        if (Math.abs(deltaPx) < PORTRAIT_SWITCH_DRAG_THRESHOLD_PX) return;
        gesture.dragging = true;
      }
      gesture.lastDeltaPx = deltaPx;
      // Cancelling the move blocks scrolling and the synthetic click on release.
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
      setDragState({ isDragging: true, dragOffsetPx: offsetPx });

      const previewIndex = resolvePortraitSwitchTarget({
        startIndex: gesture.startIndex,
        count: segmentCount,
        deltaPx,
        pitchPx: gesture.pitchPx,
      });
      if (previewIndex !== gesture.previewIndex) {
        gesture.previewIndex = previewIndex;
        latestRef.current.onPreviewIndexChange?.(previewIndex);
      }
    };

    const finishGesture = (commit: boolean) => (event: TouchEvent) => {
      event.stopPropagation();
      const gesture = gestureRef.current;
      gestureRef.current = null;
      if (!gesture || !gesture.dragging) {
        resetDragState();
        return;
      }
      // Belt and suspenders: a canceled touchend also suppresses the click.
      if (event.cancelable) event.preventDefault();
      resetDragState();
      latestRef.current.onPreviewIndexChange?.(null);
      if (!commit) return;

      const durationMs = Math.max(1, performance.now() - gesture.startTime);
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
      // Clear either a drag preview or a desktop hover preview when the
      // control itself unmounts.
      latestRef.current.onPreviewIndexChange?.(null);
      gestureRef.current = null;
    };
  }, []);

  return { rootRef, isDragging, dragOffsetPx };
}

export function portraitSwitchThumbTransform(
  index: number,
  dragOffsetPx: number,
  orientation: PortraitSwitchOrientation = 'horizontal',
): string {
  const translate = orientation === 'vertical' ? 'translateY' : 'translateX';
  return `${translate}(calc(${index} * (var(--portrait-switch-button-size) + var(--portrait-switch-gap)) + ${dragOffsetPx}px))`;
}
