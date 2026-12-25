'use client';

import * as Effect from 'effect/Effect';
import { useEffect, useState } from 'react';

import { portStep } from '@daoyuan/effect-kit/ports';
import { fork } from '@daoyuan/effect-kit/run';
import { useAppEntranceReadiness } from '@daoyuan/ui/app-entrance';
import type {
  OverlayScrollbars as OverlayScrollbarsInstance,
  PartialOptions,
} from 'overlayscrollbars';

const SCROLL_REGION_SELECTOR = '.c-scroll-region';
const VERTICAL_SCROLL_OVERFLOW_VALUES = new Set(['auto', 'overlay', 'scroll']);

const SCROLLBAR_OPTIONS = {
  overflow: {
    x: 'hidden',
    y: 'scroll',
  },
  scrollbars: {
    theme: 'os-theme-daoyuan',
    visibility: 'auto',
    autoHide: 'scroll',
    autoHideDelay: 900,
    dragScroll: true,
  },
} satisfies PartialOptions;

/** OverlayScrollbars marks the regions it enhances with these attributes and sets their overflow through them. */
const ENHANCEMENT_ATTRIBUTE_PREFIX = 'data-overlayscrollbars';

/**
 * The vertical overflow the page's own styles give a region. An enhanced region's computed overflow is the
 * enhancement's, so its markers are lifted for the read and put back in the same task, before anything renders.
 */
function authoredOverflowY(target: HTMLElement): string {
  const markers = Array.from(target.attributes)
    .filter(({ name }) => name.startsWith(ENHANCEMENT_ATTRIBUTE_PREFIX))
    .map(({ name, value }) => [name, value] as const);
  for (const [name] of markers) target.removeAttribute(name);
  const overflowY = getComputedStyle(target).overflowY;
  for (const [name, value] of markers) target.setAttribute(name, value);
  return overflowY;
}

function isVerticalScrollRegion(target: HTMLElement): boolean {
  return VERTICAL_SCROLL_OVERFLOW_VALUES.has(authoredOverflowY(target));
}

/**
 * Whether native scrollbars float over the content, so a scrolling box loses no width to one. The library
 * decides this by the same measurement; measuring first saves every phone and most Macs its download, which
 * would hold the entrance. A zoomed layout can round to a difference here, so the library still has the last word.
 */
function nativeScrollbarsOverlaid(): boolean {
  const probe = document.createElement('div');
  probe.style.cssText = 'position: fixed; visibility: hidden; width: 200px; height: 200px; overflow: scroll;';
  document.body.append(probe);
  const overlaid = probe.offsetWidth === probe.clientWidth;
  probe.remove();
  return overlaid;
}

/**
 * Styled scrollbars for regions where the platform shows classic, space-taking scrollbars.
 *
 * Enhancing a region swaps its native scrollbar for an overlay, which widens the region's content, and each
 * (re)measure briefly hides that content. Both are visible jumps, so the first pass runs right after hydration and
 * holds the document entrance until it is done, and later passes only touch regions that actually changed: a
 * resize rechecks which regions scroll at the new size instead of rebuilding every enhanced one on every frame.
 */
export function WikiScrollbarCompatibility() {
  const [settled, setSettled] = useState(false);
  useAppEntranceReadiness({ ready: settled });

  useEffect(() => {
    let disposed = false;
    let disposeEnhancement = () => {};
    const settle = () => {
      if (!disposed) setSettled(true);
    };

    const initializeEnhancement = Effect.gen(function* () {
      if (nativeScrollbarsOverlaid()) {
        settle();
        return;
      }
      const { OverlayScrollbars } = yield* portStep(() => import('overlayscrollbars'));
      if (disposed) return;
      if (OverlayScrollbars.env().scrollbarsOverlaid.y) {
        settle();
        return;
      }

      const instances = new Map<HTMLElement, OverlayScrollbarsInstance>();
      let observer: MutationObserver | undefined;
      let initializationFrame = 0;
      let synchronizationFrame = 0;
      let recheckPending = false;

      const initialize = (target: HTMLElement) => {
        if (instances.has(target)) return;

        const existing = OverlayScrollbars(target);
        const instance = existing ?? OverlayScrollbars(
          {
            target,
            elements: {
              viewport: target,
            },
            cancel: {
              nativeScrollbarsOverlaid: true,
              body: null,
            },
          },
          SCROLLBAR_OPTIONS,
        );

        if (!instance.state().destroyed) {
          instances.set(target, instance);
        }
      };

      const synchronizeRegions = () => {
        synchronizationFrame = 0;
        // Only a resize can change whether an enhanced region still scrolls; mutations add or remove regions.
        const recheck = recheckPending;
        recheckPending = false;
        for (const [target, instance] of instances) {
          if (!target.isConnected || (recheck && !isVerticalScrollRegion(target))) {
            instance.destroy();
            instances.delete(target);
          }
        }

        document.querySelectorAll<HTMLElement>(SCROLL_REGION_SELECTOR).forEach((target) => {
          if (!instances.has(target) && isVerticalScrollRegion(target)) initialize(target);
        });
      };

      // One synchronization per frame, however many mutation batches land in it.
      const scheduleSynchronization = () => {
        if (synchronizationFrame) return;
        synchronizationFrame = requestAnimationFrame(synchronizeRegions);
      };

      const addsScrollRegion = (node: Node) => (
        node instanceof Element
        && (node.matches(SCROLL_REGION_SELECTOR) || node.querySelector(SCROLL_REGION_SELECTOR) !== null)
      );
      const removesEnhancedRegion = (node: Node) => {
        for (const target of instances.keys()) {
          if (node === target || node.contains(target)) return true;
        }
        return false;
      };

      // A navigation's DOM swap, a list update or the scrollbars' own
      // elements are only relevant when they add a scroll region or remove
      // an enhanced one; every other batch skips the document scan.
      const handleMutations = (records: MutationRecord[]) => {
        if (synchronizationFrame) return;
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (addsScrollRegion(node)) {
              scheduleSynchronization();
              return;
            }
          }
          if (instances.size === 0) continue;
          for (const node of record.removedNodes) {
            if (removesEnhancedRegion(node)) {
              scheduleSynchronization();
              return;
            }
          }
        }
      };

      // An enhanced region follows its own size changes. A resize can still move a breakpoint that turns a
      // region's scrolling on or off, so it rechecks every region once per frame, and leaves the rest alone.
      const handleResize = () => {
        recheckPending = true;
        scheduleSynchronization();
      };

      initializationFrame = requestAnimationFrame(() => {
        initializationFrame = requestAnimationFrame(() => {
          if (disposed) return;
          synchronizeRegions();
          settle();
          observer = new MutationObserver(handleMutations);
          observer.observe(document.body, { childList: true, subtree: true });
          window.addEventListener('resize', handleResize, { passive: true });
        });
      });

      disposeEnhancement = () => {
        window.removeEventListener('resize', handleResize);
        observer?.disconnect();
        cancelAnimationFrame(initializationFrame);
        cancelAnimationFrame(synchronizationFrame);
        instances.forEach((instance) => instance.destroy());
        instances.clear();
      };
    }).pipe(
      // Without the library the native scrollbars stay, and the page still enters.
      Effect.catch(() => Effect.sync(settle)),
      Effect.tapDefect(() => Effect.sync(settle)),
    );

    const initializing = fork(initializeEnhancement);

    return () => {
      disposed = true;
      initializing.interruptUnsafe();
      disposeEnhancement();
    };
  }, []);

  return null;
}
