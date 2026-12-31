'use client';

import * as Effect from 'effect/Effect';

import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { fork, liveRunner, type EffectRunner } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { isAppEntranceActive } from '@daoyuan/ui/app-entrance';
import { holdGridReflow } from '@daoyuan/ui/grid-reflow';
import { Component, createElement, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';

export type GridFrame = { x: number; y: number; width: number; height: number };
export type GridMotion = { frame: GridFrame; animation: Animation };
export type GridTarget = {
  element: HTMLElement;
  x: number;
  y: number;
  width: number;
  transformX?: number;
  transformY?: number;
};
const GRID_REFLOW_INTERVAL = 150;
export const GRID_REFLOW_DURATION = 320;

/** Shared resize cadence and scroll guard. Layout and visible-item ownership
 * stay with each grid; neither observer nor animation interrupts input. */
export function observeGridResize(grid: HTMLElement, {
  measure, mediaQuery, onStart, onEnd, runner = liveRunner,
}: {
  measure: (animate: boolean) => void;
  mediaQuery: string;
  onStart: () => void;
  onEnd: () => void;
  /** Runs the resize cadence's waits on its clock; tests pass a virtual one. */
  runner?: EffectRunner;
}): () => void {
  let lastWidth = grid.getBoundingClientRect().width;
  const lifetime = createLifetime(runner);
  const measureSlot = lifetime.slot();
  const settleSlot = lifetime.slot();
  let release: (() => void) | undefined;
  const end = () => {
    if (!release) return;
    onEnd();
    release();
    release = undefined;
  };
  const resize = () => {
    const width = grid.getBoundingClientRect().width;
    // A width changing to or from zero is a visibility change, not reordering. Measure immediately without delay or animation. Delayed measurement would preserve the old virtual window while hidden, mount the entire list and postpone virtualization after becoming visible.
    if (width <= 0 || lastWidth <= 0) {
      lastWidth = width;
      end();
      measure(false);
      return;
    }
    if (Math.abs(width - lastWidth) < 0.5) {
      if (!release) measure(false);
      return;
    }
    lastWidth = width;
    if (!window.matchMedia?.(mediaQuery).matches) {
      measure(false);
      return;
    }
    if (!release) {
      release = holdGridReflow();
      onStart();
    }
    if (!measureSlot.armed) {
      measureSlot.arm(GRID_REFLOW_INTERVAL, () => measure(true));
    }
    settleSlot.arm(GRID_REFLOW_INTERVAL + GRID_REFLOW_DURATION + 80, end);
  };
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize);
  observer?.observe(grid);
  if (grid.parentElement) observer?.observe(grid.parentElement);
  window.addEventListener('resize', resize);
  return () => {
    observer?.disconnect();
    window.removeEventListener('resize', resize);
    lifetime.close();
    release?.();
  };
}

/**
 * An animation's `finished` rejects with an `AbortError` when the animation is
 * cancelled, which means a retarget or an unmount took over. Anything else is
 * a failure and propagates.
 */
function isCancelledAnimation(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

/** The baseline for the next reflow: a playing FLIP contributes its target frame
 * rather than its current visual position. A rect read mid-animation is a
 * transition state, and tweening from it makes the next reflow first pull the
 * card back toward the middle; the target frame is where this reflow ends, so
 * consecutive reflows continue from the previous end. Elements are keyed by
 * their view-transition name, so a baseline still matches after React remounts
 * the node. */
export function captureSettledFrames(
  grid: HTMLElement,
  elements: Iterable<HTMLElement>,
  motions: ReadonlyMap<HTMLElement, GridMotion>,
): Map<string | HTMLElement, GridFrame> {
  const origin = grid.getBoundingClientRect();
  return new Map(Array.from(elements, (element) => {
    const settled = motions.get(element)?.frame;
    if (settled) return [element.style.viewTransitionName || element, settled];
    const rect = element.getBoundingClientRect();
    return [element.style.viewTransitionName || element, {
      x: rect.x - origin.x, y: rect.y - origin.y, width: rect.width, height: rect.height,
    }];
  }));
}

/** Writes one frame per target, cancelling and retargeting any FLIP already in
 * flight (see the `from` precedence below). All rects are read before any
 * animation is cancelled or written, so a retarget cannot observe its own write.
 * Only transforms animate; actual card widths and measured heights change once
 * per layout. */
export function animateGridFrames(
  grid: HTMLElement,
  targets: readonly GridTarget[],
  previous: Map<string | HTMLElement, GridFrame> | null,
  motions: Map<HTMLElement, GridMotion>,
  timing?: { delay: number; duration: number },
): void {
  const origin = grid.getBoundingClientRect();
  // The Web Animations API takes no var(), so the token is read here, before any write.
  const easing = getComputedStyle(grid).getPropertyValue('--ease-standard').trim() || 'ease-out';
  const changes = targets.flatMap(({ element, transformX, transformY, ...target }) => {
    const frame = { ...target, height: element.offsetHeight };
    const running = motions.get(element);
    if (running && Object.keys(frame).every((key) => (
      Math.abs(frame[key as keyof GridFrame] - running.frame[key as keyof GridFrame]) < 0.5
    ))) return [];
    const rect = running ? element.getBoundingClientRect() : null;
    // The settled baseline wins over the live rect: it holds the previous
    // reflow's endpoint (or a settled measurement), so a reflow that lands while
    // an element is still moving continues from where that reflow was headed
    // instead of from a mid-flight position. The live rect only answers for a
    // tween already in flight that the baseline cannot place (the resize path
    // consumes its baseline after one use); an element the baseline never saw and
    // that is not moving has no `from` at all and fades in.
    const from = previous?.get(element.style.viewTransitionName || element) ?? (rect
      ? { x: rect.x - origin.x, y: rect.y - origin.y, width: rect.width, height: rect.height }
      : null);
    return [{ element, frame, from, running, transformX: transformX ?? frame.x, transformY: transformY ?? frame.y }];
  });
  for (const { element, frame, from, running, transformX, transformY } of changes) {
    if (typeof element.animate !== 'function') continue;
    running?.animation.cancel();
    if (!from) {
      if (previous) element.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 160,
        ...(timing ? { delay: timing.delay, fill: 'backwards' as const } : {}),
      });
      continue;
    }
    const animation = element.animate([
      { transform: `translate(${transformX + from.x - frame.x}px, ${transformY + from.y - frame.y}px) scale(${from.width / frame.width}, ${from.height / Math.max(1, frame.height)})` },
      { transform: `translate(${transformX}px, ${transformY}px) scale(1)` },
    ], { duration: GRID_REFLOW_DURATION, easing, fill: 'both', ...timing });
    motions.set(element, { frame, animation });
    fork(awaitPort(animation.finished).pipe(
      Effect.map(() => {
        if (motions.get(element)?.animation !== animation) return;
        motions.delete(element);
        animation.cancel();
      }),
      // A cancelled animation was retargeted or unmounted; its successor owns the element.
      Effect.catchIf(isCancelledAnimation, () => Effect.void),
    ));
  }
  for (const [element, motion] of motions) {
    if (!element.isConnected) {
      motion.animation.cancel();
      motions.delete(element);
    }
  }
}

/** The mounted items' visible key sequence, in document order. The key is the
 * view-transition name: it is also how a baseline matches an element, so a
 * remounted node still reads as the same item. */
function mountedItemSequence(items: Iterable<HTMLElement>): string {
  return Array.from(items, (element) => element.style.viewTransitionName).join('\n');
}

function hasUsableBaseline(
  frames: ReadonlyMap<string | HTMLElement, GridFrame> | null,
): frames is Map<string | HTMLElement, GridFrame> {
  if (frames === null) return false;
  for (const frame of frames.values()) {
    if (frame.width > 0 && frame.height > 0) return true;
  }
  return false;
}

/** A CSS entrance animation on a card root means something else already owns the
 * card's motion, and a second tween on top of it fights — the reveal windows in
 * both grids put theirs on the card root, which is an `article`. `getAnimations`
 * reports only animations on that element and its own pseudo-elements, so a
 * descendant's feedback (a skeleton shimmer, an applause pulse) never suppresses
 * a reorder, and neither do this module's own FLIPs: `animateGridFrames`
 * retargets those itself. Environments without `getAnimations` (jsdom) are read
 * as "no animation". */
function hasEntryAnimation(grid: HTMLElement): boolean {
  for (const card of grid.querySelectorAll<HTMLElement>('article')) {
    if (
      typeof card.getAnimations === 'function'
      && card.getAnimations().some((animation) => 'animationName' in animation)
    ) return true;
  }
  return false;
}

type GridBaseline = Readonly<{ sequence: string; frames: Map<string | HTMLElement, GridFrame> | null }>;
type GridReorderBaselineProps = Readonly<{ items: readonly unknown[]; capture: () => void }>;

/**
 * Reads the mounted items just before a commit that changes the item array
 * touches the DOM. React offers that moment only to class components, and it is
 * the only one that costs nothing otherwise: a baseline read after each commit
 * forces a synchronous layout on every row a scroll mounts, for a reorder that
 * rarely follows.
 */
class GridReorderBaseline extends Component<GridReorderBaselineProps> {
  override shouldComponentUpdate(next: GridReorderBaselineProps): boolean {
    return next.items !== this.props.items;
  }

  override getSnapshotBeforeUpdate(previous: GridReorderBaselineProps): null {
    // The mounted items belong to the previous commit, and so do its guards.
    previous.capture();
    return null;
  }

  // React requires this beside getSnapshotBeforeUpdate; the hook's layout effect uses the baseline.
  override componentDidUpdate(): void {}

  override render(): null {
    return null;
  }
}

/**
 * Tween the mounted items from where they were to where this commit put them.
 * Layout and visible-item ownership stay with each grid: the caller supplies the
 * item selector and the final geometry, this hook owns the reorder signal, the
 * guards, and the baseline. The caller renders the returned element anywhere
 * inside its own output; it draws nothing and takes the baseline.
 */
export function useGridReorderFlip({
  grid: gridRef,
  items,
  itemSelector,
  targets,
  motions,
  suspended,
}: {
  /** The grid container; the origin every frame is measured against. */
  grid: RefObject<HTMLElement | null>;
  /** The ordered items. Only a change of this reference can be a reorder. */
  items: readonly unknown[];
  /** Mounted item elements; their view-transition names are the sequence. */
  itemSelector: string;
  /** Where this commit put the mounted items. Read only when a tween starts. */
  targets: (grid: HTMLElement) => readonly GridTarget[];
  motions: RefObject<Map<HTMLElement, GridMotion>>;
  /** The grid is not laid out yet, a resize reflow owns these elements, or a modal froze them. */
  suspended: boolean;
}): ReactNode {
  /** Set only by a commit that changes the items, and used up by it. */
  const baselineRef = useRef<GridBaseline | null>(null);

  const capture = () => {
    const grid = gridRef.current;
    if (!grid) return;
    const mountedItems = grid.querySelectorAll<HTMLElement>(itemSelector);
    baselineRef.current = {
      sequence: mountedItemSequence(mountedItems),
      // Cards the entrance is moving, or of a suspended grid, have no settled position to tween from.
      frames: suspended || isAppEntranceActive() ? null : captureSettledFrames(grid, mountedItems, motions.current),
    };
  };

  useLayoutEffect(() => {
    const baseline = baselineRef.current;
    baselineRef.current = null;
    const grid = gridRef.current;
    if (!baseline || !grid) return;
    // The reorder signal must come from the item order, not from the mounted
    // window: scrolling moves the window and changes its key sequence, which is
    // the window moving rather than the list being reordered. A new item array
    // *and* a changed visible sequence together are a reorder.
    if (baseline.sequence === mountedItemSequence(grid.querySelectorAll<HTMLElement>(itemSelector))) return;
    // Only a usable baseline makes a picture: a grid captured while hidden holds
    // zero-size frames, and tweening from those would grow the cards out of
    // nothing. A hidden grid must not tween either — nobody would see it, and a
    // resize reflow can own the same elements in that commit.
    if (
      !suspended
      && hasUsableBaseline(baseline.frames)
      && grid.getBoundingClientRect().width > 0
      && !hasEntryAnimation(grid)
      && window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches
    ) {
      animateGridFrames(grid, targets(grid), baseline.frames, motions.current);
    }
  });

  return createElement(GridReorderBaseline, { items, capture });
}
