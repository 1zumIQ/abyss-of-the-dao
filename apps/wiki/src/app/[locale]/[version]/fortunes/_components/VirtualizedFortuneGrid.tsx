'use client';
import { messages } from "./messages";
import { useTranslations } from '@daoyuan/i18n/react';

import { memo, useEffect, useMemo, useRef, type CSSProperties } from 'react';

import { displayFortuneName } from '@daoyuan/content/fortune/domain';
import { useAppRouterWindowVirtualizer } from '@daoyuan/ui/window-virtualizer';
import type { FortuneSummaryRecord } from '@/features/fortune/contracts';
import { SearchHighlightedText } from '@/shared/search/SearchHighlight';
import { chunkRows, useGridMetrics } from '@/shared/shell/grid-metrics';
import { useFortunePage } from "./FortunePageProvider";

type VirtualGridStyle = CSSProperties & {
  '--virtual-grid-columns'?: string;
  '--virtual-row-start'?: string;
};

const VIRTUALIZATION_THRESHOLD = 40;
const fortuneGrid = {
  gapProperty: '--fortune-grid-gap',
  defaultGapRem: 0.5,
  cardMinProperty: '--fortune-grid-card-min',
  defaultCardMinRem: 7,
  rowHeightProperty: '--fortune-grid-row-height',
  defaultRowHeightRem: 2.75,
};

const FortuneListItem = memo(function FortuneListItem({ fortune, selected, onSelect }: {
  fortune: FortuneSummaryRecord;
  selected: boolean;
  onSelect: (id: number) => void;
}) {
  return (
    <button
      type="button"
      className={`c-fortune-list__item c-fortune-list__item--${fortune.category}`}
      aria-current={selected ? 'true' : undefined}
      onClick={() => onSelect(fortune.id)}
      onMouseEnter={() => { if (!selected) onSelect(fortune.id); }}
      onFocus={() => onSelect(fortune.id)}
    >
      <span className="c-fortune-list__name">
        <SearchHighlightedText text={displayFortuneName(fortune.name)} />
      </span>
    </button>
  );
});

export function VirtualizedFortuneGrid({ fortunes }: { fortunes: FortuneSummaryRecord[] }) {
  const t = useTranslations(messages);
  const { selectedFortuneId, selectFortune } = useFortunePage();
  const gridRef = useRef<HTMLElement | null>(null);
  const metrics = useGridMetrics(gridRef, fortunes.length, fortuneGrid);
  const rows = useMemo(() => chunkRows(fortunes, metrics.columns), [fortunes, metrics.columns]);
  const shouldVirtualize = fortunes.length > VIRTUALIZATION_THRESHOLD;
  const {
    isActive: isVirtualizing,
    virtualItems: virtualRows,
    totalSize,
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
            onSelect={selectFortune}
          />
        ))}
      </section>
    );
  }

  return (
    <section ref={gridRef} className="c-fortune-virtual-grid" aria-label={t('fortuneList')} style={gridStyle}>
      <div className="c-fortune-virtual-grid__spacer" style={{ height: `${totalSize}px` }}>
        {virtualRows.map((virtualRow) => {
          const row = rows[virtualRow.index] ?? [];
          const rowStyle: VirtualGridStyle = {
            '--virtual-row-start': `${virtualRow.start - metrics.scrollMargin}px`,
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
                    onSelect={selectFortune}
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
