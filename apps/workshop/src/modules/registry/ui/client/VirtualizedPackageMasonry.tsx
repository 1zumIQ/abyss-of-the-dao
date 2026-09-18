'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { gridItemTransitionName, isGridReflowActive, registerGridReflowLayout } from '@daoyuan/ui/grid-reflow';
import { defaultRangeExtractor } from '@tanstack/react-virtual';
import { flushSync } from 'react-dom';
import { useAppRouterWindowVirtualizer } from '@daoyuan/ui/window-virtualizer';
import { revealDelayMs } from './directory-order-reveal-timing';
import { MasonryPackageCard } from './MasonryPackageCard';
import type { PublicPackageListItemV1 } from '@/modules/registry/domain/contracts';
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

/** 首屏静态窗口大小;目录骨架瓦片数与它保持一致。 */
export const INITIAL_VISIBLE_ITEMS = 12;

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
  '--reveal-delay'?: string;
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
  const gridRef = useRef<HTMLElement>(null);
  const measureGridRef = useRef<() => void>(() => undefined);
  const previousFrames = useRef<Map<string | HTMLElement, GridFrame> | null>(null);
  const motions = useRef(new Map<HTMLElement, GridMotion>());
  const retainedIndices = useRef<number[]>([]);
  const [reflowing, setReflowing] = useState(false);
  const [metrics, setMetrics] = useState<MasonryMetrics>({
    columns: 1, columnWidth: 280, gap: 12, scrollMargin: 0, textHeight: 128,
  });
  // 网格是否有真实盒子。被揭示遮罩隐藏时读数是零,此时必须让虚拟化停用:零尺寸下
  // TanStack 的窗口会塌成全量,整份列表都会被挂载(实测 120 项 620px 画布)。
  const [measurable, setMeasurable] = useState(false);

  useBrowserLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const measure = (animate = false) => {
      const style = getComputedStyle(grid);
      const gap = Number.parseFloat(style.columnGap) || 12;
      const width = grid.getBoundingClientRect().width;
      if (width <= 0) {
        setMeasurable(false);
        return;
      }
      setMeasurable(true);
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
    const thumbnail = items[index]?.thumbnail;
    const ratio = thumbnail ? thumbnail.width / thumbnail.height : 2 / 3;
    return metrics.columnWidth / ratio + metrics.textHeight;
  }, [items, metrics.columnWidth, metrics.textHeight]);
  const rangeExtractor = useCallback<typeof defaultRangeExtractor>((range) => (
    reflowing ? [...new Set([
      ...defaultRangeExtractor(range),
      ...retainedIndices.current.filter((index) => index < items.length),
    ])].sort((a, b) => a - b) : defaultRangeExtractor(range)
  ), [items.length, reflowing]);

  const { isActive, virtualizer } = useAppRouterWindowVirtualizer<HTMLDivElement>({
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

  const entries = virtualizer.getVirtualItems();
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

  // 顺序变化(切换排序或筛选)用一次 FLIP 把卡片从原位滑到新位。侧栏列宽变化由
  // observeGridResize 的 FLIP 负责,它在 RO 回调里同步置位 `reflowing`(早于度量提交),
  // 因此两条路径不会同时驱动同一批元素。
  useGridReorderFlip({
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
    <section ref={gridRef} className="c-directory-masonry" aria-label="公开内容">
      {isActive ? (
        <div className="c-directory-masonry__canvas" style={{ height: virtualizer.getTotalSize() }}>
          {entries.map((entry) => items[entry.index] ? (
            <div key={entry.key} data-index={entry.index} ref={measureCard}
              className="c-directory-masonry__item"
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
      ) : (
        <div className="c-directory-masonry__initial">
          {items.slice(0, INITIAL_VISIBLE_ITEMS).map((item, index) => (
            <div className="c-directory-masonry__initial-item" key={item.packageId}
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
