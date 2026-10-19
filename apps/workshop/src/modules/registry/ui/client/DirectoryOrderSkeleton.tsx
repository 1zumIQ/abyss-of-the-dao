'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@/modules/registry/ui/messages';

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { AppEntranceHold } from '@daoyuan/ui/app-entrance';

import { INITIAL_VISIBLE_ITEMS, readDirectoryGridGeometry } from './directory-grid-geometry';
import { resolveDirectorySkeletonTiles } from './directory-order-skeleton-tiles';

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/**
 * The pending skeleton uses the shared shimmer primitive. Its outer completing state controls exit, its label
 * explains the wait, and its tile count follows the initial viewport. Until it exits it holds the full-site
 * preloader, so document loads reveal the arranged grid instead of this skeleton.
 */
export function DirectoryOrderSkeleton({
  exiting,
  itemCount,
  label: suppliedLabel,
}: Readonly<{ exiting: boolean; itemCount: number; label?: string }>) {
  const t = useTranslations(registryMessages);
  const label = suppliedLabel ?? t("arranging_directory_content");
  const tilesRef = useRef<HTMLDivElement | null>(null);
  const tileCount = useDirectorySkeletonTiles(tilesRef, itemCount);

  return (
    <div
      className="c-directory-order__skeleton"
      role="status"
      aria-hidden={exiting || undefined}
    >
      {exiting ? null : <AppEntranceHold />}
      <div
        ref={tilesRef}
        className="c-directory-masonry__initial c-directory-order__tiles"
        aria-hidden="true"
      >
        {Array.from({ length: tileCount }, (_, index) => (
          <div className="c-directory-order__tile" key={index}>
            <div className="c-skeleton c-directory-order__tile-media" />
            <div className="c-skeleton c-directory-order__tile-line" />
            <div className="c-skeleton c-directory-order__tile-line c-directory-order__tile-line--short" />
          </div>
        ))}
      </div>
      <span className="sr-only">{label}</span>
    </div>
  );
}

/**
 * Before hydration use the masonry static-window capacity. Measure viewport coverage in a layout effect before
 * painting and recompute on viewport changes, capped by actual item count.
 */
function useDirectorySkeletonTiles(
  tilesRef: RefObject<HTMLDivElement | null>,
  itemCount: number,
): number {
  const [tileCount, setTileCount] = useState(() => Math.min(itemCount, INITIAL_VISIBLE_ITEMS));

  useBrowserLayoutEffect(() => {
    const element = tilesRef.current;
    if (!element) return undefined;
    const update = () => {
      const bounds = element.getBoundingClientRect();
      if (bounds.width <= 0) return;
      const tileHeights = Array.from(element.children, (tile) => tile.getBoundingClientRect().height)
        .filter((height) => height > 0);
      if (tileHeights.length === 0) return;
      setTileCount(resolveDirectorySkeletonTiles({
        columns: readDirectoryGridGeometry(element, bounds.width).columns,
        // Readers may have scrolled past the skeleton top; add at most one viewport of tiles.
        firstScreenHeightPx: window.innerHeight - Math.max(0, bounds.top),
        itemCount,
        minTileHeightPx: Math.min(...tileHeights),
      }));
    };

    update();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(element);
    window.addEventListener('resize', update);

    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [itemCount, tilesRef]);

  return Math.min(itemCount, tileCount);
}
