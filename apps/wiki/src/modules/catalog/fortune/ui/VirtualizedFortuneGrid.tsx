'use client';
import { messages } from './messages';
import { useTranslations } from '@daoyuan/i18n/react';

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';

import { displayFortuneName } from '@daoyuan/catalog/fortune/domain';
import { useAppRouterWindowVirtualizer } from '@daoyuan/ui/window-virtualizer';
import type { FortuneSummaryRecord } from '@/modules/catalog/fortune/contracts';
import { SearchHighlightedText } from '@/shared/ui/SearchHighlight';
import { useFortunePage } from './FortunePageProvider';

type GridMetrics = {
  columns: number;
  gapPx: number;
  rowHeightPx: number;
  scrollMargin: number;
};

type VirtualGridStyle = CSSProperties & {
  '--virtual-grid-columns'?: string;
  '--virtual-row-start'?: string;
};

const VIRTUALIZATION_THRESHOLD = 40;
const DEFAULT_GRID_CARD_MIN_REM = 7;
const DEFAULT_GRID_GAP_REM = 0.5;
const DEFAULT_ROW_HEIGHT_REM = 2.75;
const METRIC_DELTA = 0.5;
const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

function getRootFontSize(): number {
  if (typeof window === 'undefined') return 16;
  return Number.parseFloat(window.getComputedStyle(document.documentElement).fontSize) || 16;
}

function parseCssLength(value: string, fallbackPx: number): number {
  const trimmed = value.trim();
  if (!trimmed) return fallbackPx;
  if (trimmed.endsWith('rem')) return (Number.parseFloat(trimmed) || 0) * getRootFontSize() || fallbackPx;
  if (trimmed.endsWith('px')) return Number.parseFloat(trimmed) || fallbackPx;
  const numeric = Number.parseFloat(trimmed);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallbackPx;
}

function readCssLength(style: CSSStyleDeclaration, property: string, fallbackRem: number): number {
  return parseCssLength(style.getPropertyValue(property), fallbackRem * getRootFontSize());
}

function chunkFortunes(
  fortunes: FortuneSummaryRecord[],
  columns: number,
): FortuneSummaryRecord[][] {
  const rows: FortuneSummaryRecord[][] = [];
  const safeColumns = Math.max(1, columns);
  for (let index = 0; index < fortunes.length; index += safeColumns) {
    rows.push(fortunes.slice(index, index + safeColumns));
  }
  return rows;
}

function hasMetricChanged(current: GridMetrics, next: GridMetrics): boolean {
  return (
    current.columns !== next.columns
    || Math.abs(current.gapPx - next.gapPx) > METRIC_DELTA
    || Math.abs(current.rowHeightPx - next.rowHeightPx) > METRIC_DELTA
    || Math.abs(current.scrollMargin - next.scrollMargin) > METRIC_DELTA
  );
}

function measureGrid(element: HTMLElement): GridMetrics {
  const style = window.getComputedStyle(element);
  const width = element.getBoundingClientRect().width || element.offsetWidth || window.innerWidth;
  const gapPx = readCssLength(style, '--fortune-grid-gap', DEFAULT_GRID_GAP_REM);
  const cardMinPx = readCssLength(style, '--fortune-grid-card-min', DEFAULT_GRID_CARD_MIN_REM);
  const rowHeightPx = readCssLength(style, '--fortune-grid-row-height', DEFAULT_ROW_HEIGHT_REM);
  const columns = Math.max(1, Math.floor((width + gapPx) / (cardMinPx + gapPx)));
  const scrollMargin = element.getBoundingClientRect().top + window.scrollY;
  return { columns, gapPx, rowHeightPx, scrollMargin };
}

function FortuneListItem({ fortune, selected, onSelect, onHover }: {
  fortune: FortuneSummaryRecord;
  selected: boolean;
  onSelect: (id: number) => void;
  onHover: (id: number) => void;
}) {
  return (
    <button
      type="button"
      className={`c-fortune-list__item c-fortune-list__item--${fortune.category}`}
      aria-current={selected ? 'true' : undefined}
      onClick={() => onSelect(fortune.id)}
      onMouseEnter={() => onHover(fortune.id)}
      onFocus={() => onSelect(fortune.id)}
    >
      <span className="c-fortune-list__name">
        <SearchHighlightedText text={displayFortuneName(fortune.name)} />
      </span>
    </button>
  );
}

export function VirtualizedFortuneGrid({ fortunes }: { fortunes: FortuneSummaryRecord[] }) {
  const t = useTranslations(messages);
  const { selectedFortuneId, selectFortune } = useFortunePage();
  const gridRef = useRef<HTMLElement | null>(null);
  const [metrics, setMetrics] = useState<GridMetrics>(() => ({
    columns: 1,
    gapPx: DEFAULT_GRID_GAP_REM * 16,
    rowHeightPx: DEFAULT_ROW_HEIGHT_REM * 16,
    scrollMargin: 0,
  }));

  useBrowserLayoutEffect(() => {
    if (!gridRef.current) return undefined;
    const element = gridRef.current;
    const updateMetrics = () => {
      const next = measureGrid(element);
      setMetrics((current) => (hasMetricChanged(current, next) ? next : current));
    };
    updateMetrics();
    const frame = window.requestAnimationFrame(updateMetrics);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(updateMetrics);
    observer?.observe(element);
    window.addEventListener('resize', updateMetrics);
    return () => {
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('resize', updateMetrics);
    };
  }, [fortunes.length]);

  const rows = useMemo(() => chunkFortunes(fortunes, metrics.columns), [fortunes, metrics.columns]);
  const shouldVirtualize = fortunes.length > VIRTUALIZATION_THRESHOLD;
  const {
    isActive: isVirtualizing,
    virtualizer: rowVirtualizer,
  } = useAppRouterWindowVirtualizer<HTMLDivElement>({
    count: rows.length,
    estimateSize: () => metrics.rowHeightPx,
    gap: metrics.gapPx,
    getItemKey: (index) => rows[index]?.[0]?.id ?? index,
    overscan: 4,
    scrollMargin: metrics.scrollMargin,
    enabled: shouldVirtualize && rows.length > 0,
  });

  useEffect(() => {
    rowVirtualizer.measure();
  }, [
    isVirtualizing,
    metrics.columns,
    metrics.gapPx,
    metrics.rowHeightPx,
    rowVirtualizer,
  ]);

  function handleSelect(id: number) {
    selectFortune(id);
  }
  function handleHover(id: number) {
    if (id === selectedFortuneId) return;
    selectFortune(id);
  }

  const gridStyle: VirtualGridStyle = { '--virtual-grid-columns': String(metrics.columns) };

  if (!isVirtualizing) {
    const staticFortunes = shouldVirtualize
      ? fortunes.slice(0, VIRTUALIZATION_THRESHOLD)
      : fortunes;

    return (
      <section
        ref={gridRef}
        className="c-fortune-virtual-grid c-fortune-virtual-grid--static"
        aria-label={t('fortuneList')}
        style={gridStyle}
      >
        {staticFortunes.map((fortune) => (
          <FortuneListItem
            key={fortune.id}
            fortune={fortune}
            selected={selectedFortuneId === fortune.id}
            onSelect={handleSelect}
            onHover={handleHover}
          />
        ))}
      </section>
    );
  }

  const virtualRows = rowVirtualizer.getVirtualItems();

  return (
    <section ref={gridRef} className="c-fortune-virtual-grid" aria-label={t('fortuneList')} style={gridStyle}>
      <div className="c-fortune-virtual-grid__spacer" style={{ height: `${rowVirtualizer.getTotalSize()}px` }}>
        {virtualRows.map((virtualRow) => {
          const row = rows[virtualRow.index] ?? [];
          const rowStyle: VirtualGridStyle = {
            '--virtual-row-start': `${virtualRow.start - rowVirtualizer.options.scrollMargin}px`,
          };
          return (
            <div
              key={virtualRow.key}
              ref={rowVirtualizer.measureElement}
              className="c-fortune-virtual-grid__row"
              data-index={virtualRow.index}
              style={rowStyle}
            >
              <div className="c-fortune-virtual-grid__row-grid">
                {row.map((fortune) => (
                  <FortuneListItem
                    key={fortune.id}
                    fortune={fortune}
                    selected={selectedFortuneId === fortune.id}
                    onSelect={handleSelect}
                    onHover={handleHover}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
