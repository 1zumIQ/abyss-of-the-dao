'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/authoring/ui/editor/assets/messages';


import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import {
  animateGridFrames,
  captureSettledFrames,
  observeGridResize,
  type GridFrame,
  type GridMotion,
} from '@daoyuan/ui/live-grid-reflow';
import {
  gridItemTransitionName,
  isGridReflowActive,
  registerGridReflowLayout,
} from '@daoyuan/ui/grid-reflow';
import { useAppRouterWindowVirtualizer } from '@daoyuan/ui/window-virtualizer';
import { defaultRangeExtractor } from '@tanstack/react-virtual';
import { flushSync } from 'react-dom';

import type { WorkshopAuthoringAssetDescriptorV1 } from '@/modules/authoring/domain';

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
const INITIAL_VISIBLE_ITEMS = 12;
/** Fixed card content outside the image occupies about 7.5rem, including name, path, metadata, actions, and spacing. */
const CARD_TEXT_HEIGHT_REM = 7.5;
const DEFAULT_ASPECT_RATIO = 4 / 3;

type MasonryMetrics = Readonly<{
  columns: number;
  columnWidth: number;
  gap: number;
  scrollMargin: number;
  textHeight: number;
}>;

type GalleryItemStyle = CSSProperties & Readonly<{
  '--masonry-item-width'?: string;
  '--masonry-item-x'?: string;
  '--masonry-item-y'?: string;
}>;

export interface AssetGalleryProps {
  assets: readonly WorkshopAuthoringAssetDescriptorV1[];
  /** Asset ID requiring editor navigation focus. Render the complete static gallery when present because virtualization omits offscreen focus targets from the DOM. */
  focusAssetId?: string | null;
  renderCard: (asset: WorkshopAuthoringAssetDescriptorV1) => ReactNode;
}

/** Draft image masonry places images by aspect ratio in the shortest column and mounts only the visible window. Shares the directory masonry infrastructure: window virtualization, measured lanes, initial static fallback, and FLIP column transitions. CSS variables --assets-card-min and --assets-gallery-columns determine columns. */
export function AssetGallery({ assets, focusAssetId = null, renderCard }: AssetGalleryProps) {
  const translateCopy = useTranslations(messages);
  const focusIndex = focusAssetId ? assets.findIndex((asset) => asset.assetId === focusAssetId) : -1;
  const virtualize = focusIndex < 0;
  const gridRef = useRef<HTMLElement>(null);
  const measureGridRef = useRef<(animate?: boolean) => void>(() => undefined);
  const previousFrames = useRef<Map<string | HTMLElement, GridFrame> | null>(null);
  const motions = useRef(new Map<HTMLElement, GridMotion>());
  const retainedIndices = useRef<number[]>([]);
  const [reflowing, setReflowing] = useState(false);
  const [metrics, setMetrics] = useState<MasonryMetrics>({
    columns: 1, columnWidth: 208, gap: 12, scrollMargin: 0, textHeight: 120,
  });

  useBrowserLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const measure = (animate = false) => {
      const style = getComputedStyle(grid);
      const gap = Number.parseFloat(style.columnGap) || 12;
      const width = grid.getBoundingClientRect().width;
      if (width <= 0) return;
      const rootFontSize = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const minimumWidth = (Number.parseFloat(style.getPropertyValue('--assets-card-min')) || 13) * rootFontSize;
      const fixedColumns = Number.parseInt(style.getPropertyValue('--assets-gallery-columns'), 10);
      const columns = fixedColumns > 0 ? fixedColumns : Math.max(1, Math.floor((width + gap) / (minimumWidth + gap)));
      const next: MasonryMetrics = {
        columns,
        columnWidth: (width - gap * (columns - 1)) / columns,
        gap,
        scrollMargin: grid.getBoundingClientRect().top + window.scrollY,
        textHeight: rootFontSize * CARD_TEXT_HEIGHT_REM,
      };
      if (animate) {
        previousFrames.current = captureSettledFrames(
          grid,
          grid.querySelectorAll<HTMLElement>('.c-assets-gallery__item'),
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

  const getItemKey = useCallback((index: number) => assets[index]?.assetId ?? index, [assets]);
  const estimateSize = useCallback((index: number) => {
    const asset = assets[index];
    const ratio = asset && asset.height > 0 ? asset.width / asset.height : DEFAULT_ASPECT_RATIO;
    return metrics.columnWidth / ratio + metrics.textHeight;
  }, [assets, metrics.columnWidth, metrics.textHeight]);
  const rangeExtractor = useCallback<typeof defaultRangeExtractor>((range) => (
    reflowing ? [...new Set([
      ...defaultRangeExtractor(range),
      ...retainedIndices.current.filter((index) => index < assets.length),
    ])].sort((a, b) => a - b) : defaultRangeExtractor(range)
  ), [assets.length, reflowing]);

  const { isActive, virtualizer } = useAppRouterWindowVirtualizer<HTMLDivElement>({
    count: assets.length,
    lanes: metrics.columns,
    laneAssignmentMode: 'measured',
    getItemKey,
    estimateSize,
    rangeExtractor,
    gap: metrics.gap,
    overscan: metrics.columns * 2,
    scrollMargin: metrics.scrollMargin,
    enabled: virtualize,
  });

  // Column-width changes are reflow, not new content above the viewport; disable TanStack upward-scroll compensation.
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
  useBrowserLayoutEffect(() => {
    const grid = gridRef.current;
    if (!reflowing || !grid) return;
    animateGridFrames(grid, entries.flatMap((entry) => {
      const element = virtualizer.elementsCache.get(entry.key);
      return element ? [{ element, width: metrics.columnWidth,
        x: entry.lane * (metrics.columnWidth + metrics.gap), y: entry.start - metrics.scrollMargin }] : [];
    }), previousFrames.current, motions.current);
    previousFrames.current = null;
  }, [entries, metrics, reflowing, virtualizer]);

  return (
    <section ref={gridRef} className="c-assets-gallery" aria-label={translateCopy("assetgallery.draftImages")}>
      {isActive ? (
        <div className="c-assets-gallery__canvas" style={{ height: virtualizer.getTotalSize() }}>
          {entries.map((entry) => assets[entry.index] ? (
            <div key={entry.key} data-index={entry.index} ref={measureCard}
              className="c-assets-gallery__item"
              style={{
                viewTransitionName: gridItemTransitionName('workshop-asset', assets[entry.index].assetId),
                '--masonry-item-width': `${metrics.columnWidth}px`,
                '--masonry-item-x': `${entry.lane * (metrics.columnWidth + metrics.gap)}px`,
                '--masonry-item-y': `${entry.start - metrics.scrollMargin}px`,
              } as GalleryItemStyle}>
              {renderCard(assets[entry.index])}
            </div>
          ) : null)}
        </div>
      ) : (
        <div className="c-assets-gallery__static">
          {assets.slice(0, virtualize ? INITIAL_VISIBLE_ITEMS : assets.length).map((asset) => (
            <div className="c-assets-gallery__static-item" key={asset.assetId}
              style={{ viewTransitionName: gridItemTransitionName('workshop-asset', asset.assetId) }}>
              {renderCard(asset)}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
