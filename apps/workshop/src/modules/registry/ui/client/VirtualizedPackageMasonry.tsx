'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { gridItemTransitionName, isGridReflowActive, registerGridReflowLayout } from '@daoyuan/ui/grid-reflow';
import { flushSync } from 'react-dom';
import { useAppRouterWindowVirtualizer } from '@daoyuan/ui/window-virtualizer';
import { PackageCard } from './PackageCard';
import type { PublicPackageListItemV1 } from '@/modules/registry/domain/contracts';
import type { PackageGridProps } from './package-grid-props';

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
const INITIAL_VISIBLE_ITEMS = 12;

type MasonryMetrics = {
  columns: number;
  columnWidth: number;
  gap: number;
  scrollMargin: number;
  textHeight: number;
};

type MasonryStyle = CSSProperties & {
  '--masonry-item-width'?: string;
  '--masonry-item-x'?: string;
  '--masonry-item-y'?: string;
};

/** Variable-height cards occupy the shortest lane; only the visible window is mounted. */
export function VirtualizedPackageMasonry<Item extends PublicPackageListItemV1>({
  items,
  downloadCounts,
  showPublisher,
  renderAction,
  renderStatus,
}: PackageGridProps<Item>) {
  const gridRef = useRef<HTMLElement>(null);
  const measureGridRef = useRef<() => void>(() => undefined);
  const [metrics, setMetrics] = useState<MasonryMetrics>({
    columns: 1, columnWidth: 280, gap: 12, scrollMargin: 0, textHeight: 128,
  });

  useBrowserLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const measure = () => {
      const style = getComputedStyle(grid);
      const gap = Number.parseFloat(style.columnGap) || 12;
      const width = grid.getBoundingClientRect().width;
      if (width <= 0) return;
      const rootFontSize = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const minimumWidth = (Number.parseFloat(style.getPropertyValue('--directory-card-min')) || 15) * rootFontSize;
      const fixedColumns = Number.parseInt(style.getPropertyValue('--directory-columns'), 10);
      const columns = fixedColumns > 0 ? fixedColumns : Math.max(1, Math.floor((width + gap) / (minimumWidth + gap)));
      const next: MasonryMetrics = {
        columns,
        columnWidth: (width - gap * (columns - 1)) / columns,
        gap,
        scrollMargin: grid.getBoundingClientRect().top + window.scrollY,
        textHeight: rootFontSize * 8,
      };
      setMetrics((current) => Object.keys(next).some((key) => (
        Math.abs(current[key as keyof MasonryMetrics] - next[key as keyof MasonryMetrics]) > 0.5
      )) ? next : current);
    };
    measureGridRef.current = measure;
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(grid);
    if (grid.parentElement) observer?.observe(grid.parentElement);
    window.addEventListener('resize', measure);
    return () => {
      measureGridRef.current = () => undefined;
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  const { isActive, virtualizer } = useAppRouterWindowVirtualizer<HTMLDivElement>({
    count: items.length,
    lanes: metrics.columns,
    laneAssignmentMode: 'measured',
    getItemKey: (index) => items[index]?.packageId ?? index,
    estimateSize: (index) => {
      const thumbnail = items[index]?.thumbnail;
      const ratio = thumbnail ? thumbnail.width / thumbnail.height : 2 / 3;
      return metrics.columnWidth / ratio + metrics.textHeight;
    },
    gap: metrics.gap,
    overscan: metrics.columns * 2,
    scrollMargin: metrics.scrollMargin,
  });

  // A sidebar reflow is not newly loaded content above the reading position.
  // Configure TanStack before refs/layout effects perform synchronous measures.
  // eslint-disable-next-line react-hooks/immutability -- TanStack Virtual instance config API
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
    virtualizer.measure();
    // Existing keyed cards keep their refs when width/lanes change. Re-read
    // their actual heights now instead of waiting for ResizeObserver.
    for (const element of virtualizer.elementsCache.values()) {
      measureCard(element);
    }
  }, [metrics.columnWidth, metrics.columns, virtualizer, measureCard]);

  useBrowserLayoutEffect(() => registerGridReflowLayout(() => {
    // View Transition suppresses rendering, including ResizeObserver delivery.
    // Commit columns and card measurements synchronously inside its callback.
    flushSync(() => measureGridRef.current());
  }), []);

  const card = (item: Item) => (
    <PackageCard item={item} layout="gallery"
      downloadCount={downloadCounts?.get(item.packageId) ?? null}
      showPublisher={showPublisher}
      action={renderAction?.(item)} status={renderStatus?.(item)} />
  );

  return (
    <section ref={gridRef} className="c-directory-masonry" aria-label="公开内容">
      {isActive ? (
        <div className="c-directory-masonry__canvas" style={{ height: virtualizer.getTotalSize() }}>
          {virtualizer.getVirtualItems().map((entry) => items[entry.index] ? (
            <div key={entry.key} data-index={entry.index} ref={measureCard}
              className="c-directory-masonry__item"
              style={{
                viewTransitionName: gridItemTransitionName('workshop-card', items[entry.index].packageId),
                '--masonry-item-width': `${metrics.columnWidth}px`,
                '--masonry-item-x': `${entry.lane * (metrics.columnWidth + metrics.gap)}px`,
                '--masonry-item-y': `${entry.start - metrics.scrollMargin}px`,
              } as MasonryStyle}>
              {card(items[entry.index])}
            </div>
          ) : null)}
        </div>
      ) : (
        <div className="c-directory-masonry__initial">
          {items.slice(0, INITIAL_VISIBLE_ITEMS).map((item) => (
            <div className="c-directory-masonry__initial-item" key={item.packageId}
              style={{ viewTransitionName: gridItemTransitionName('workshop-card', item.packageId) }}>{card(item)}</div>
          ))}
        </div>
      )}
    </section>
  );
}
