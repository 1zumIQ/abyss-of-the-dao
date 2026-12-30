'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { flushSync } from 'react-dom';

/** Rounding slack: layout offsets are whole pixels while the space may not be. */
const FIT_TOLERANCE_PX = 2;

type SegmentPitch = { size: number; pitch: number; vertical: boolean };

export type PortraitIndexRailEdges = { atStart: boolean; atEnd: boolean };

function pixels(value: string): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function measureSegmentPitch(segments: ArrayLike<HTMLElement>, vertical: boolean): SegmentPitch | null {
  const first = segments[0];
  const last = segments[segments.length - 1];
  if (!first || !last || segments.length < 2) return null;
  // Layout offsets ignore the transforms modal motion applies to the controls.
  const span = vertical ? last.offsetTop - first.offsetTop : last.offsetLeft - first.offsetLeft;
  return {
    size: vertical ? first.offsetHeight : first.offsetWidth,
    pitch: span / (segments.length - 1),
    vertical,
  };
}

type RailFit = { overflows: boolean; naturalPitch: SegmentPitch | null };

/**
 * Whether every numbered control fits the space the switch may take. A
 * scrolling rail may size its segments for touch, so it judges fit by the
 * pitch the segments had before the rail started to scroll.
 */
function measureRailFit(
  root: HTMLElement,
  segmentSelector: string,
  { count, vertical, scrollable, naturalPitch }: {
    count: number;
    vertical: boolean;
    scrollable: boolean;
    naturalPitch: SegmentPitch | null;
  },
): RailFit {
  const measured = measureSegmentPitch(root.querySelectorAll<HTMLElement>(segmentSelector), vertical);
  const pitch = scrollable ? naturalPitch ?? measured : measured;
  if (!pitch) return { overflows: false, naturalPitch };
  const extent = (count - 1) * pitch.pitch + pitch.size;
  const style = getComputedStyle(root);
  const padding = vertical
    ? pixels(style.paddingTop) + pixels(style.paddingBottom)
    : pixels(style.paddingLeft) + pixels(style.paddingRight);
  let available: number;
  if (vertical) {
    // The vertical rail keeps its block-axis limit while it scrolls inside a shorter band.
    const limit = Number.parseFloat(style.maxHeight);
    if (!Number.isFinite(limit)) return { overflows: false, naturalPitch: pitch };
    const border = pixels(style.borderTopWidth) + pixels(style.borderBottomWidth);
    available = limit - (style.boxSizing === 'border-box' ? padding + border : 0);
  } else {
    // The horizontal switch shrinks to the inline space left beside its siblings.
    available = root.clientWidth - padding;
  }
  return { overflows: extent > available + FIT_TOLERANCE_PX, naturalPitch: pitch };
}

function railGap(rail: HTMLElement, vertical: boolean): number {
  const style = getComputedStyle(rail);
  return pixels(vertical ? style.rowGap : style.columnGap);
}

/** Scrolls only the rail, never its ancestors, so one neighbour of the segment shows too. */
function revealSegment(rail: HTMLElement, segment: HTMLElement, vertical: boolean) {
  const position = vertical ? segment.offsetTop : segment.offsetLeft;
  const size = vertical ? segment.offsetHeight : segment.offsetWidth;
  const viewport = vertical ? rail.clientHeight : rail.clientWidth;
  const scroll = vertical ? rail.scrollTop : rail.scrollLeft;
  const margin = Math.max(0, Math.min(size + railGap(rail, vertical), (viewport - size) / 2));
  let target = scroll;
  if (position - margin < scroll) target = position - margin;
  else if (position + size + margin > scroll + viewport) target = position + size + margin - viewport;
  if (Math.abs(target - scroll) < 0.5) return;
  rail.scrollTo(vertical
    ? { top: target, behavior: 'instant' }
    : { left: target, behavior: 'instant' });
}

type UsePortraitIndexRailParams = {
  rootRef: RefObject<HTMLElement | null>;
  railRef: RefObject<HTMLElement | null>;
  segmentSelector: string;
  count: number;
  activeIndex: number;
  vertical: boolean;
};

/**
 * Keeps a numbered switch that outgrows its space reachable: its segments
 * scroll inside the pill, the active segment stays in sight after selection
 * and resizes, and step controls page through the rest. A set that fits keeps
 * the plain switch.
 */
export function usePortraitIndexRail({
  rootRef,
  railRef,
  segmentSelector,
  count,
  activeIndex,
  vertical,
}: UsePortraitIndexRailParams) {
  const [scrollable, setScrollable] = useState(false);
  const [edges, setEdges] = useState<PortraitIndexRailEdges>({ atStart: true, atEnd: false });
  const naturalPitchRef = useRef<SegmentPitch | null>(null);
  const latestRef = useRef({ count, activeIndex, vertical, scrollable });

  useLayoutEffect(() => {
    latestRef.current = { count, activeIndex, vertical, scrollable };
  });

  const syncEdges = useCallback(() => {
    const rail = railRef.current;
    if (!rail || !latestRef.current.scrollable) return;
    const railVertical = latestRef.current.vertical;
    const scroll = railVertical ? rail.scrollTop : rail.scrollLeft;
    const limit = railVertical
      ? rail.scrollHeight - rail.clientHeight
      : rail.scrollWidth - rail.clientWidth;
    const next = { atStart: scroll <= 1, atEnd: scroll >= limit - 1 };
    setEdges((previous) => (
      previous.atStart === next.atStart && previous.atEnd === next.atEnd ? previous : next
    ));
  }, [railRef]);

  const revealActive = useCallback(() => {
    const rail = railRef.current;
    const latest = latestRef.current;
    if (!rail || !latest.scrollable) return;
    const segment = rail.querySelectorAll<HTMLElement>(segmentSelector)[latest.activeIndex];
    if (segment) revealSegment(rail, segment, latest.vertical);
  }, [railRef, segmentSelector]);

  const measureOverflow = useCallback((): boolean | null => {
    const root = rootRef.current;
    if (!root) return null;
    const { count: segmentCount, vertical: railVertical, scrollable: railScrollable } = latestRef.current;
    const fit = measureRailFit(root, segmentSelector, {
      count: segmentCount,
      vertical: railVertical,
      scrollable: railScrollable,
      naturalPitch: naturalPitchRef.current,
    });
    naturalPitchRef.current = fit.naturalPitch;
    return fit.overflows;
  }, [rootRef, segmentSelector]);

  useLayoutEffect(() => {
    if (scrollable && naturalPitchRef.current?.vertical !== vertical) {
      // A turned rail judges fit again from its plain layout on the new axis.
      setScrollable(false);
      return;
    }
    if (typeof ResizeObserver !== 'undefined') return;
    const overflows = measureOverflow();
    if (overflows !== null && overflows !== scrollable) setScrollable(overflows);
  }, [count, measureOverflow, scrollable, vertical]);

  // Selection doesn't change the rail's fit. Let its observer handle any
  // change in available space after the new portrait has sized the cover.
  useLayoutEffect(() => {
    if (!scrollable) return;
    revealActive();
    syncEdges();
  }, [activeIndex, count, revealActive, scrollable, syncEdges, vertical]);

  useLayoutEffect(() => {
    const container = rootRef.current?.parentElement;
    if (!container || typeof ResizeObserver === 'undefined') return;
    // The first report runs after layout and before paint. Reobserve when the
    // segments change even if the space their parent offers stays the same.
    const observer = new ResizeObserver(() => {
      const overflows = measureOverflow();
      if (overflows === null) return;
      // Commit before paint so a resize never shows the segments spilling for a frame.
      if (overflows !== latestRef.current.scrollable) {
        flushSync(() => setScrollable(overflows));
        return;
      }
      revealActive();
      syncEdges();
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [count, measureOverflow, revealActive, rootRef, syncEdges, vertical]);

  useEffect(() => {
    const rail = railRef.current;
    if (!rail || !scrollable || vertical) return;
    // A mouse wheel only scrolls vertically; over a horizontal rail it pages the rail instead.
    const handleWheel = (event: WheelEvent) => {
      if (event.ctrlKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE
        ? 16
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? rail.clientWidth : 1;
      const delta = event.deltaY * unit;
      const limit = rail.scrollWidth - rail.clientWidth;
      if ((delta < 0 && rail.scrollLeft <= 0) || (delta > 0 && rail.scrollLeft >= limit - 1)) return;
      event.preventDefault();
      rail.scrollBy({ left: delta, behavior: 'instant' });
    };
    rail.addEventListener('wheel', handleWheel, { passive: false });
    return () => rail.removeEventListener('wheel', handleWheel);
  }, [railRef, scrollable, vertical]);

  const page = useCallback((direction: -1 | 1) => {
    const rail = railRef.current;
    if (!rail) return;
    const railVertical = latestRef.current.vertical;
    const segment = rail.querySelector<HTMLElement>(segmentSelector);
    const pitch = segment
      ? (railVertical ? segment.offsetHeight : segment.offsetWidth) + railGap(rail, railVertical)
      : 0;
    const viewport = railVertical ? rail.clientHeight : rail.clientWidth;
    // The last segment of one page stays in sight at the edge of the next.
    const distance = direction * Math.max(pitch, viewport - pitch);
    rail.scrollBy(railVertical ? { top: distance } : { left: distance });
  }, [railRef, segmentSelector]);

  return { scrollable, edges, page, syncEdges };
}
