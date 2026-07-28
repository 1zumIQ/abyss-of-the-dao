'use client';

import { useEffect } from 'react';
import {
  OverlayScrollbars,
  type OverlayScrollbars as OverlayScrollbarsInstance,
  type PartialOptions,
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
    if (OverlayScrollbars.env().scrollbarsOverlaid.y) {
      return;
    }

    const instances = new Map<HTMLElement, OverlayScrollbarsInstance>();
    let observer: MutationObserver | undefined;
    let initializationFrame = 0;
    let synchronizationFrame = 0;

    const scheduleSynchronization = () => {
      cancelAnimationFrame(synchronizationFrame);
      synchronizationFrame = requestAnimationFrame(synchronizeRegions);
    };

    const initialize = (target: HTMLElement, isBody = false) => {
      if (instances.has(target)) {
        return;
      }

      const existing = OverlayScrollbars(target);
      const instance = existing ?? OverlayScrollbars(
        {
          target,
          elements: {
            viewport: isBody ? null : target,
          },
          cancel: {
            nativeScrollbarsOverlaid: true,
            body: isBody ? false : null,
          },
        },
        SCROLLBAR_OPTIONS,
      );

      if (!instance.state().destroyed) {
        instances.set(target, instance);
      }
    };

    const synchronizeRegions = () => {
      initialize(document.body, true);
      document.querySelectorAll<HTMLElement>(SCROLL_REGION_SELECTOR).forEach((target) => {
        if (isVerticalScrollRegion(target)) {
          initialize(target);
        }
      });

      for (const [target, instance] of instances) {
        if (target !== document.body && !target.isConnected) {
          instance.destroy();
          instances.delete(target);
        }
      }
    };

    const handleResize = () => {
      for (const [target, instance] of instances) {
        if (target !== document.body) {
          instance.destroy();
          instances.delete(target);
        }
      }
      scheduleSynchronization();
    };

    const start = () => {
      initializationFrame = requestAnimationFrame(() => {
        initializationFrame = requestAnimationFrame(() => {
          synchronizeRegions();
          observer = new MutationObserver(scheduleSynchronization);
          observer.observe(document.body, { childList: true, subtree: true });
          window.addEventListener('resize', handleResize, { passive: true });
        });
      });
    };

    if (document.readyState === 'complete') {
      start();
    } else {
      window.addEventListener('load', start, { once: true });
    }

    return () => {
      window.removeEventListener('load', start);
      window.removeEventListener('resize', handleResize);
      observer?.disconnect();
      cancelAnimationFrame(initializationFrame);
      cancelAnimationFrame(synchronizationFrame);
      instances.forEach((instance) => instance.destroy());
      instances.clear();
    };
  }, []);

  return null;
}
