'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { gridItemTransitionName, isGridReflowActive, registerGridReflowLayout } from '@daoyuan/ui/grid-reflow';
import { defaultRangeExtractor } from '@tanstack/react-virtual';
import { flushSync } from 'react-dom';
import { useAppRouterWindowVirtualizer } from '@daoyuan/ui/window-virtualizer';
import { useAppEntranceReadiness } from '@daoyuan/ui/app-entrance';
import { revealDelayMs } from '@daoyuan/ui/reveal';
import { MasonryPackageCard } from '../MasonryPackageCard';
import { INITIAL_VISIBLE_ITEMS, readDirectoryGridGeometry, type DirectoryGridGeometry } from './grid-geometry';
import type { PublicPackageListItemV1 } from '@daoyuan/registry/domain/contracts';
import type { PackageGridProps } from './package-grid-props';
import {
  animateGridFrames,
  captureSettledFrames,
  observeGridResize,
  useGridReorderFlip,
  type GridFrame,
  type GridMotion,
} from '@daoyuan/ui/live-grid-reflow';

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

type MasonryMetrics = DirectoryGridGeometry & {
  scrollMargin: number;
};

type MasonryStyle = CSSProperties & {
  '--masonry-item-width'?: string;
  '--masonry-item-x'?: string;
  '--masonry-item-y'?: string;
  '--reveal-delay'?: string;
};

/**
 * Geometry, measured card heights and canvas height of the last mounted masonry, kept for the page's
 * lifetime. A remount (returning from a package page) starts from them: it reserves the canvas height at once,
 * so the router can restore the scroll position, and it lays out from measured heights, so no size
 * correction moves that position afterwards.
 */
const remembered: {
  metrics: MasonryMetrics | null;
  columnWidth: number;
  heights: Map<string, number>;
  totalSize: number;
} = { metrics: null, columnWidth: 0, heights: new Map(), totalSize: 0 };

const DEFAULT_METRICS: MasonryMetrics = {
  columns: 1, columnWidth: 280, gap: 12, scrollMargin: 0, textHeight: 128,
};

/** The mounted masonry items; reorder FLIP and resize reflow share this one set. */
const ITEM_ELEMENTS = '.c-directory-masonry__item';

/** Variable-height cards occupy the shortest lane; only the visible window is mounted. */
export function VirtualizedPackageMasonry<Item extends PublicPackageListItemV1>({
  items,
  downloadCounts,
  showPublisher,
  renderAction,
  renderStatus,
}: PackageGridProps<Item>) {
  const t = useTranslations(registryMessages);
  const gridRef = useRef<HTMLElement>(null);
  const measureGridRef = useRef<() => void>(() => undefined);
  const previousFrames = useRef<Map<string | HTMLElement, GridFrame> | null>(null);
  const motions = useRef(new Map<HTMLElement, GridMotion>());
  const retainedIndices = useRef<number[]>([]);
  const [reflowing, setReflowing] = useState(false);
  const [metrics, setMetrics] = useState<MasonryMetrics>(() => remembered.metrics ?? DEFAULT_METRICS);
  // Disable virtualization while the reveal hides the grid and geometry is zero;
  // TanStack otherwise expands its window to mount the complete list.
  const [measurable, setMeasurable] = useState(() => remembered.metrics !== null);
  // A remount holds the previous canvas height until the virtual window takes over. A grid without
  // geometry (hidden by the reveal) falls back to the static first window as before.
  const [reservedSize] = useState(() => (remembered.metrics === null ? null : remembered.totalSize));

  useBrowserLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const measure = (animate = false) => {
      const width = grid.getBoundingClientRect().width;
      if (width <= 0) {
        setMeasurable(false);
        return;
      }
      setMeasurable(true);
      const next: MasonryMetrics = {
        ...readDirectoryGridGeometry(grid, width),
        scrollMargin: grid.getBoundingClientRect().top + window.scrollY,
      };
      if (animate) {
        previousFrames.current = captureSettledFrames(
          grid,
          grid.querySelectorAll<HTMLElement>(ITEM_ELEMENTS),
          motions.current,
        );
      }
      setMetrics((current) => Object.keys(next).some((key) => (
        Math.abs(current[key as keyof MasonryMetrics] - next[key as keyof MasonryMetrics]) > 0.5
      )) ? next : current);
    };
    measureGridRef.current = measure;
    measure();
    const activeMotions = motions.current;
    const disconnect = observeGridResize(grid, {
      mediaQuery: '(min-width: 40.001rem) and (prefers-reduced-motion: no-preference)',
      measure: (animate) => {
        if (animate) flushSync(() => measure(true));
        else measure();
      },
      onStart: () => {
        retainedIndices.current = Array.from(grid.querySelectorAll<HTMLElement>('[data-index]'), (item) => Number(item.dataset.index));
        setReflowing(true);
      },
      onEnd: () => {
        for (const motion of activeMotions.values()) motion.animation.cancel();
        activeMotions.clear();
        previousFrames.current = null;
        retainedIndices.current = [];
        setReflowing(false);
      },
    });
    return () => {
      measureGridRef.current = () => undefined;
      disconnect();
      for (const motion of activeMotions.values()) motion.animation.cancel();
      activeMotions.clear();
    };
  }, []);

  const getItemKey = useCallback((index: number) => items[index]?.packageId ?? index, [items]);
  const estimateSize = useCallback((index: number) => {
    const item = items[index];
    // A height measured at this column width is exact, so a remount lays out without corrections.
    const measured = item && Math.abs(remembered.columnWidth - metrics.columnWidth) <= 0.5
      ? remembered.heights.get(item.packageId) : undefined;
    if (measured !== undefined) return measured;
    const thumbnail = item?.thumbnail;
    const ratio = thumbnail ? thumbnail.width / thumbnail.height : 2 / 3;
    return metrics.columnWidth / ratio + metrics.textHeight;
  }, [items, metrics.columnWidth, metrics.textHeight]);
  const rangeExtractor = useCallback<typeof defaultRangeExtractor>((range) => (
    reflowing ? [...new Set([
      ...defaultRangeExtractor(range),
      ...retainedIndices.current.filter((index) => index < items.length),
    ])].sort((a, b) => a - b) : defaultRangeExtractor(range)
  ), [items.length, reflowing]);

  const { isActive, virtualItems: entries, totalSize, isScrolling, virtualizer } = useAppRouterWindowVirtualizer<HTMLDivElement>({
    enabled: measurable,
    count: items.length,
    lanes: metrics.columns,
    laneAssignmentMode: 'measured',
    getItemKey,
    estimateSize,
    rangeExtractor,
    gap: metrics.gap,
    overscan: metrics.columns * 2,
    scrollMargin: metrics.scrollMargin,
  });

  // Ordering reveals the mounted grid first; usable geometry and the first
  // virtual window then release the document preloader independently.
  useAppEntranceReadiness({ ready: items.length === 0 || isActive });

  // A sidebar reflow is not newly loaded content above the reading position.
  // Configure TanStack before refs/layout effects perform synchronous measures.
  virtualizer.shouldAdjustScrollPositionOnItemSizeChange = (item, _delta, instance) => (
    !isGridReflowActive() && item.start < (instance.scrollOffset ?? 0)
      && instance.scrollDirection !== 'backward'
  );

  const measureCard = useCallback((element: HTMLDivElement | null) => {
    virtualizer.measureElement(element);
    // TanStack defers measureElement to ResizeObserver while scrolling. A
    // transition still needs real sizes now, including newly mounted cards.
    if (element && isGridReflowActive()) {
      virtualizer.resizeItem(virtualizer.indexFromElement(element), element.offsetHeight);
    }
  }, [virtualizer]);

  useBrowserLayoutEffect(() => {
    // A new order packs its lanes afresh as well: TanStack keeps lanes by index, so a reordered list would
    // otherwise inherit the previous order's columns, and a remount could not reproduce that arrangement.
    virtualizer.measure();
    // Existing keyed cards keep their refs when width/lanes change. Re-read
    // their actual heights now instead of waiting for ResizeObserver.
    for (const element of virtualizer.elementsCache.values()) {
      // A card removed by this commit lingers here; its old data-index names another package in a new order.
      if (element.isConnected) measureCard(element);
    }
  }, [items, metrics.columnWidth, metrics.columns, virtualizer, measureCard]);

  useBrowserLayoutEffect(() => registerGridReflowLayout(() => {
    // View Transition suppresses rendering, including ResizeObserver delivery.
    // Commit columns and card measurements synchronously inside its callback.
    flushSync(() => measureGridRef.current());
  }), []);

  // Remember the geometry and each measured height for the next mount. Heights belong to one column
  // width; a different width starts a new set.
  useBrowserLayoutEffect(() => {
    if (!isActive) return;
    remembered.metrics = metrics;
    remembered.totalSize = totalSize;
    if (Math.abs(remembered.columnWidth - metrics.columnWidth) > 0.5) {
      remembered.columnWidth = metrics.columnWidth;
      remembered.heights = new Map();
    }
    for (const entry of entries) {
      if (virtualizer.elementsCache.has(entry.key)) remembered.heights.set(String(entry.key), entry.size);
    }
  }, [entries, isActive, metrics, totalSize, virtualizer]);

  const itemTargets = useCallback(() => entries.flatMap((entry) => {
    const element = virtualizer.elementsCache.get(entry.key);
    return element ? [{ element, width: metrics.columnWidth,
      x: entry.lane * (metrics.columnWidth + metrics.gap), y: entry.start - metrics.scrollMargin }] : [];
  }), [entries, metrics.columnWidth, metrics.gap, metrics.scrollMargin, virtualizer]);

  useBrowserLayoutEffect(() => {
    const grid = gridRef.current;
    if (!reflowing || !grid) return;
    animateGridFrames(grid, itemTargets(), previousFrames.current, motions.current);
    previousFrames.current = null;
  }, [entries, itemTargets, reflowing]);

  // Use one FLIP transition when sorting or filtering changes item order. Column-width
  // changes use observeGridResize, which sets reflowing before measurements commit,
  // so the two paths never animate the same elements together.
  const reorderBaseline = useGridReorderFlip({
    grid: gridRef,
    items,
    itemSelector: ITEM_ELEMENTS,
    targets: itemTargets,
    motions,
    suspended: reflowing,
  });

  const card = (item: Item) => (
    <MasonryPackageCard item={item}
      downloadCount={downloadCounts?.get(item.packageId) ?? null}
      showPublisher={showPublisher}
      renderAction={renderAction} renderStatus={renderStatus} />
  );

  return (
    <section ref={gridRef} className="c-directory-masonry" aria-label={t("public_content")}
      data-scrolling={isScrolling ? '' : undefined}>
      {reorderBaseline}
      {isActive ? (
        <div className="c-directory-masonry__canvas" style={{ height: totalSize }}>
          {entries.map((entry) => items[entry.index] ? (
            <div key={entry.key} data-index={entry.index} ref={measureCard}
              className="c-directory-masonry__item c-grid-reflow-item"
              style={{
                viewTransitionName: gridItemTransitionName('workshop-card', items[entry.index].packageId),
                '--masonry-item-width': `${metrics.columnWidth}px`,
                '--masonry-item-x': `${entry.lane * (metrics.columnWidth + metrics.gap)}px`,
                '--masonry-item-y': `${entry.start - metrics.scrollMargin}px`,
                '--reveal-delay': revealDelayMs(entry.index),
              } as MasonryStyle}>
              {card(items[entry.index])}
            </div>
          ) : null)}
        </div>
      ) : reservedSize !== null && measurable ? (
        <div className="c-directory-masonry__canvas" style={{ height: reservedSize }} />
      ) : (
        <div className="c-directory-masonry__initial">
          {items.slice(0, INITIAL_VISIBLE_ITEMS).map((item, index) => (
            <div className="c-directory-masonry__initial-item c-grid-reflow-item" key={item.packageId}
              style={{
                viewTransitionName: gridItemTransitionName('workshop-card', item.packageId),
                '--reveal-delay': revealDelayMs(index),
              } as MasonryStyle}>{card(item)}</div>
          ))}
        </div>
      )}
    </section>
  );
}
