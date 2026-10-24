'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@/modules/registry/ui/messages';

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';

import type { PublicPackageListItemV1 } from '@/modules/registry/domain/contracts';
import { useAppRouterWindowVirtualizer } from '@daoyuan/ui/window-virtualizer';
import { useAppEntranceReadiness } from '@daoyuan/ui/app-entrance';

import type { PackageGridProps } from './package-grid-props';
import { VirtualizedPackageMasonry } from './VirtualizedPackageMasonry';

import { PackageCard } from '../PackageCard';


type VirtualGridStyle = CSSProperties & {
  '--virtual-grid-columns'?: string;
  '--virtual-row-start'?: string;
};

type GridMetrics = {
  columns: number;
  gapPx: number;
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

/* Column counts match registry.css, with two columns starting at 40rem. */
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
  // Virtual rows own their inner grid gap; static lists keep the gap on the outer grid.
  const gapSource = element.querySelector<HTMLElement>(
    '.c-pub-virtual-grid__row-grid',
  ) ?? element;
  const style = window.getComputedStyle(gapSource);
  const gapPx = Number.parseFloat(style.rowGap) || DEFAULT_GRID_GAP_REM * getRootFontSize();

  return {
    columns: columnsForViewport(window.innerWidth),
    gapPx,
    scrollMargin: element.getBoundingClientRect().top + window.scrollY,
  };
}

function hasMetricChanged(current: GridMetrics, next: GridMetrics): boolean {
  return (
    current.columns !== next.columns
    || Math.abs(current.gapPx - next.gapPx) > METRIC_DELTA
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
function VirtualizedPackageRows<
  Item extends PublicPackageListItemV1 = PublicPackageListItemV1,
>({
  items,
  downloadCounts,
  showPublisher = true,
  renderAction,
  renderStatus,
}: PackageGridProps<Item>) {
  const t = useTranslations(registryMessages);
  const gridRef = useRef<HTMLElement | null>(null);
  const [estimatedRowHeightPx] = useState(
    () => DEFAULT_ROW_HEIGHT_REM * getRootFontSize(),
  );
  const [metrics, setMetrics] = useState<GridMetrics>(() => ({
    columns: 1,
    gapPx: DEFAULT_GRID_GAP_REM * 16,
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
    estimateSize: () => estimatedRowHeightPx,
    gap: metrics.gapPx,
    getItemKey: (index) => (
      `${metrics.columns}:${rows[index]?.[0]?.packageId ?? index}`
    ),
    overscan: 2,
    scrollMargin: metrics.scrollMargin,
    enabled: shouldVirtualize && rows.length > 0,
  });
  useAppEntranceReadiness({ ready: !shouldVirtualize || isVirtualizing });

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
      <section ref={gridRef} className="c-pub-grid" aria-label={t("public_content")}>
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
      aria-label={t("public_content")}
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

export function VirtualizedPackageGrid<Item extends PublicPackageListItemV1>(props: PackageGridProps<Item>) {
  return props.layout === 'gallery'
    ? <VirtualizedPackageMasonry {...props} />
    : <VirtualizedPackageRows {...props} />;
}
