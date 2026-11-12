'use client';

import { useEffect } from 'react';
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

function isVerticalScrollRegion(target: HTMLElement): boolean {
  return VERTICAL_SCROLL_OVERFLOW_VALUES.has(getComputedStyle(target).overflowY);
}

export function WikiScrollbarCompatibility() {
  useEffect(() => {
    let disposed = false;
    let disposeEnhancement = () => {};

    const initializeEnhancement = async () => {
      try {
        const { OverlayScrollbars } = await import('overlayscrollbars');
        if (disposed || OverlayScrollbars.env().scrollbarsOverlaid.y) return;

        const instances = new Map<HTMLElement, OverlayScrollbarsInstance>();
        let observer: MutationObserver | undefined;
        let initializationFrame = 0;
        let synchronizationFrame = 0;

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
          document.querySelectorAll<HTMLElement>(SCROLL_REGION_SELECTOR).forEach((target) => {
            if (!instances.has(target) && isVerticalScrollRegion(target)) initialize(target);
          });

          for (const [target, instance] of instances) {
            if (!target.isConnected) {
              instance.destroy();
              instances.delete(target);
            }
          }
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

        const handleResize = () => {
          for (const [target, instance] of instances) {
            instance.destroy();
            instances.delete(target);
          }
          cancelAnimationFrame(synchronizationFrame);
          synchronizationFrame = 0;
          scheduleSynchronization();
        };

        initializationFrame = requestAnimationFrame(() => {
          initializationFrame = requestAnimationFrame(() => {
            if (disposed) return;
            synchronizeRegions();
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
      } catch {
        // Native scrollbars remain the progressive-enhancement fallback.
      }
    };

    const start = () => {
      void initializeEnhancement();
    };

    if (document.readyState === 'complete') {
      start();
    } else {
      window.addEventListener('load', start, { once: true });
    }

    return () => {
      disposed = true;
      window.removeEventListener('load', start);
      disposeEnhancement();
    };
  }, []);

  return null;
}
