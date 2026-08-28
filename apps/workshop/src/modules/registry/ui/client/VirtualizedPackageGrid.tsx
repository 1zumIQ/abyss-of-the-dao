'use client';

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';

import type { PublicPackageListItemV1 } from '@/modules/registry/domain/contracts';
import { useAppRouterWindowVirtualizer } from '@daoyuan/ui/window-virtualizer';

import { PackageCard } from '@/modules/registry/ui/PackageCard';

export interface VirtualizedPackageGridProps<
  Item extends PublicPackageListItemV1 = PublicPackageListItemV1,
> {
  items: readonly Item[];
  downloadCounts: ReadonlyMap<string, number> | null;
  showPublisher?: boolean;
  renderAction?: (item: Item) => ReactNode;
  /** 卡片操作区下方的安装状态。 */
  renderStatus?: (item: Item) => ReactNode;
}

type VirtualGridStyle = CSSProperties & {
  '--virtual-grid-columns'?: string;
  '--virtual-row-start'?: string;
};

type GridMetrics = {
  columns: number;
  gapPx: number;
  rowHeightPx: number;
  scrollMargin: number;
};

const VIRTUALIZATION_THRESHOLD = 12;
const DEFAULT_GRID_GAP_REM = 0.75;
const DEFAULT_ROW_HEIGHT_REM = 10.5;
const METRIC_DELTA = 0.5;
const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

function getRootFontSize(): number {
  if (typeof window === 'undefined') return 16;
  return Number.parseFloat(window.getComputedStyle(document.documentElement).fontSize) || 16;
}

/* 列数必须与 registry.css 的 .c-pub-grid 断点(40rem 起两列)保持一致。 */
function columnsForViewport(viewportWidthPx: number): number {
  const rootFontSize = getRootFontSize();
  if (viewportWidthPx >= 40 * rootFontSize) return 2;
  return 1;
}

function chunkItems<Item>(items: readonly Item[], columns: number): Item[][] {
  const rows: Item[][] = [];
  const safeColumns = Math.max(1, columns);

  for (let index = 0; index < items.length; index += safeColumns) {
    rows.push(items.slice(index, index + safeColumns));
  }

  return rows;
}

function measureGrid(element: HTMLElement): GridMetrics {
  // 虚拟化激活后 gap 在内层 row-grid 上;静态回退时就在栅格本身。
  const gapSource = element.querySelector<HTMLElement>(
    '.c-pub-virtual-grid__row-grid',
  ) ?? element;
  const style = window.getComputedStyle(gapSource);
  const gapPx = Number.parseFloat(style.rowGap) || DEFAULT_GRID_GAP_REM * getRootFontSize();
  const measuredCardHeight = element
    .querySelector<HTMLElement>('.c-pub-card')
    ?.getBoundingClientRect().height;

  return {
    columns: columnsForViewport(window.innerWidth),
    gapPx,
    rowHeightPx: measuredCardHeight && measuredCardHeight > 0
      ? measuredCardHeight
      : DEFAULT_ROW_HEIGHT_REM * getRootFontSize(),
    scrollMargin: element.getBoundingClientRect().top + window.scrollY,
  };
}

function hasMetricChanged(current: GridMetrics, next: GridMetrics): boolean {
  return (
    current.columns !== next.columns
    || Math.abs(current.gapPx - next.gapPx) > METRIC_DELTA
    || Math.abs(current.rowHeightPx - next.rowHeightPx) > METRIC_DELTA
    || Math.abs(current.scrollMargin - next.scrollMargin) > METRIC_DELTA
  );
}

/**
 * Window-virtualized variant of the public package grid, following the Wiki
 * `VirtualizedCharacterGrid` pattern: SSR and the first client paint render
 * the plain `.c-pub-grid`; once the virtualizer has measured the viewport,
 * rows are windowed with absolute positioning inside a spacer. Lists at or
 * below the threshold always stay on the plain grid.
 */
export function VirtualizedPackageGrid<
  Item extends PublicPackageListItemV1 = PublicPackageListItemV1,
>({
  items,
  downloadCounts,
  showPublisher = true,
  renderAction,
  renderStatus,
}: VirtualizedPackageGridProps<Item>) {
  const gridRef = useRef<HTMLElement | null>(null);
  const [metrics, setMetrics] = useState<GridMetrics>(() => ({
    columns: 1,
    gapPx: DEFAULT_GRID_GAP_REM * 16,
    rowHeightPx: DEFAULT_ROW_HEIGHT_REM * 16,
    scrollMargin: 0,
  }));

  useBrowserLayoutEffect(() => {
    const element = gridRef.current;
    if (!element) return undefined;

    const updateMetrics = () => {
      const next = measureGrid(element);
      setMetrics((current) => (hasMetricChanged(current, next) ? next : current));
    };

    updateMetrics();
    const observer = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(updateMetrics);
    observer?.observe(element);
    window.addEventListener('resize', updateMetrics);

    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', updateMetrics);
    };
  }, [items.length]);

  const rows = useMemo(
    () => chunkItems(items, metrics.columns),
    [items, metrics.columns],
  );
  const shouldVirtualize = items.length > VIRTUALIZATION_THRESHOLD;
  const {
    isActive: isVirtualizing,
    virtualizer: rowVirtualizer,
  } = useAppRouterWindowVirtualizer<HTMLDivElement>({
    count: rows.length,
    estimateSize: () => metrics.rowHeightPx,
    gap: metrics.gapPx,
    getItemKey: (index) => rows[index]?.[0]?.packageId ?? index,
    overscan: 2,
    scrollMargin: metrics.scrollMargin,
    enabled: shouldVirtualize && rows.length > 0,
  });

  // Column or geometry changes invalidate cached per-row measurements.
  const measurementKey = [
    metrics.columns,
    metrics.gapPx,
    metrics.rowHeightPx,
    isVirtualizing,
    rows.length,
  ].join(':');
  const lastMeasurementRef = useRef<{
    key: string;
    virtualizer: typeof rowVirtualizer;
  } | null>(null);

  useEffect(() => {
    const lastMeasurement = lastMeasurementRef.current;
    if (
      lastMeasurement?.key === measurementKey
      && lastMeasurement.virtualizer === rowVirtualizer
    ) return;

    rowVirtualizer.measure();
    lastMeasurementRef.current = {
      key: measurementKey,
      virtualizer: rowVirtualizer,
    };
  }, [measurementKey, rowVirtualizer]);

  const renderCard = (item: Item) => (
    <PackageCard
      action={renderAction?.(item)}
      downloadCount={downloadCounts?.get(item.packageId) ?? null}
      item={item}
      key={item.packageId}
      showPublisher={showPublisher}
      status={renderStatus?.(item)}
    />
  );

  if (!isVirtualizing) {
    return (
      <section ref={gridRef} className="c-pub-grid" aria-label="公开内容">
        {items.map(renderCard)}
      </section>
    );
  }

  const virtualRows = rowVirtualizer.getVirtualItems();
  const gridStyle: VirtualGridStyle = {
    '--virtual-grid-columns': String(metrics.columns),
  };

  return (
    <section
      ref={gridRef}
      className="c-pub-virtual-grid"
      aria-label="公开内容"
      style={gridStyle}
    >
      <div
        className="c-pub-virtual-grid__spacer"
        style={{ height: `${rowVirtualizer.getTotalSize()}px` }}
      >
        {virtualRows.map((virtualRow) => {
          const row = rows[virtualRow.index];
          if (!row) return null;
          const rowStyle: VirtualGridStyle = {
            '--virtual-row-start': `${virtualRow.start - rowVirtualizer.options.scrollMargin}px`,
          };

          return (
            <div
              key={virtualRow.key}
              ref={rowVirtualizer.measureElement}
              className="c-pub-virtual-grid__row"
              data-index={virtualRow.index}
              style={rowStyle}
            >
              <div className="c-pub-virtual-grid__row-grid">
                {row.map(renderCard)}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
