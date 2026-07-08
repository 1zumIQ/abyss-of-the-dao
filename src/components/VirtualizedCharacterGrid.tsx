'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { useWindowVirtualizer } from '@tanstack/react-virtual';
import { CharacterCard, type CharacterPrefetchTrigger } from './CharacterCard';
import type { VersionKey } from '../config/versions';
import type { CharacterRecord, PortraitVariant } from '../domain/character';

interface VirtualizedCharacterGridProps {
  characters: CharacterRecord[];
  version: VersionKey;
  favoriteNames: Set<string>;
  onToggleFavorite: (name: string) => void;
  onOpen: (character: CharacterRecord) => void;
  onPrefetch?: (character: CharacterRecord, trigger: CharacterPrefetchTrigger) => void;
  freezeMeasurements?: boolean;
  portraitVariant?: PortraitVariant;
  getRouteTarget?: (character: CharacterRecord) => {
    href: import('next').Route;
    displayPath?: import('next').Route;
  };
}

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

const INITIAL_STATIC_CARD_COUNT = 12;
const VIRTUALIZATION_THRESHOLD = INITIAL_STATIC_CARD_COUNT;
const DEFAULT_GRID_CARD_MIN_REM = 11.125;
const DEFAULT_GRID_GAP_REM = 1;
const DEFAULT_CARD_BODY_HEIGHT_REM = 8.5;
const CARD_IMAGE_HEIGHT_RATIO = 1.5;
const METRIC_DELTA = 0.5;
const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
const gridMetricsCache = new Map<VersionKey, GridMetrics>();

function subscribeToHydration(): () => void {
  return () => undefined;
}

function getHydratedSnapshot(): boolean {
  return true;
}

function getServerHydratedSnapshot(): boolean {
  return false;
}

function useHydrated(): boolean {
  return useSyncExternalStore(subscribeToHydration, getHydratedSnapshot, getServerHydratedSnapshot);
}

function getRootFontSize(): number {
  if (typeof window === 'undefined') return 16;
  return Number.parseFloat(window.getComputedStyle(document.documentElement).fontSize) || 16;
}

function parseCssLength(value: string, fallbackPx: number): number {
  const trimmed = value.trim();
  if (!trimmed) return fallbackPx;

  if (trimmed.endsWith('rem')) {
    return (Number.parseFloat(trimmed) || 0) * getRootFontSize() || fallbackPx;
  }

  if (trimmed.endsWith('px')) {
    return Number.parseFloat(trimmed) || fallbackPx;
  }

  const numeric = Number.parseFloat(trimmed);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallbackPx;
}

function readCssLength(style: CSSStyleDeclaration, property: string, fallbackRem: number): number {
  return parseCssLength(style.getPropertyValue(property), fallbackRem * getRootFontSize());
}

function chunkCharacters(characters: CharacterRecord[], columns: number): CharacterRecord[][] {
  const rows: CharacterRecord[][] = [];
  const safeColumns = Math.max(1, columns);

  for (let index = 0; index < characters.length; index += safeColumns) {
    rows.push(characters.slice(index, index + safeColumns));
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
  const gapPx = readCssLength(style, '--character-grid-gap', DEFAULT_GRID_GAP_REM);
  const cardMinPx = readCssLength(style, '--character-grid-card-min', DEFAULT_GRID_CARD_MIN_REM);
  const bodyHeightPx = readCssLength(style, '--character-card-body-height', DEFAULT_CARD_BODY_HEIGHT_REM);
  const columns = Math.max(1, Math.floor((width + gapPx) / (cardMinPx + gapPx)));
  const cardWidth = Math.max(cardMinPx, (width - gapPx * (columns - 1)) / columns);
  const measuredCardHeight = element.querySelector<HTMLElement>('.c-character-card')?.getBoundingClientRect().height;
  const rowHeightPx = measuredCardHeight && measuredCardHeight > 0
    ? measuredCardHeight
    : cardWidth * CARD_IMAGE_HEIGHT_RATIO + bodyHeightPx;
  const scrollMargin = element.getBoundingClientRect().top + window.scrollY;

  return {
    columns,
    gapPx,
    rowHeightPx,
    scrollMargin,
  };
}

export function VirtualizedCharacterGrid({
  characters,
  version,
  favoriteNames,
  onToggleFavorite,
  onOpen,
  onPrefetch,
  freezeMeasurements = false,
  portraitVariant,
  getRouteTarget,
}: VirtualizedCharacterGridProps) {
  const gridRef = useRef<HTMLElement | null>(null);
  const hydrated = useHydrated();
  const cachedMetrics = freezeMeasurements ? gridMetricsCache.get(version) : undefined;
  const [metrics, setMetrics] = useState<GridMetrics>(() => ({
    columns: cachedMetrics?.columns ?? 1,
    gapPx: cachedMetrics?.gapPx ?? DEFAULT_GRID_GAP_REM * 16,
    rowHeightPx: cachedMetrics?.rowHeightPx ?? (DEFAULT_GRID_CARD_MIN_REM * CARD_IMAGE_HEIGHT_RATIO + DEFAULT_CARD_BODY_HEIGHT_REM) * 16,
    scrollMargin: cachedMetrics?.scrollMargin ?? 0,
  }));

  useBrowserLayoutEffect(() => {
    if (freezeMeasurements || !hydrated || !gridRef.current) return undefined;
    const element = gridRef.current;

    const updateMetrics = () => {
      const next = measureGrid(element);
      gridMetricsCache.set(version, next);
      setMetrics((current) => (hasMetricChanged(current, next) ? next : current));
    };

    updateMetrics();
    const frame = window.requestAnimationFrame(updateMetrics);
    const observer = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(updateMetrics);
    observer?.observe(element);
    window.addEventListener('resize', updateMetrics);

    return () => {
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('resize', updateMetrics);
    };
  }, [characters.length, freezeMeasurements, hydrated, version]);

  const rows = useMemo(() => chunkCharacters(characters, metrics.columns), [characters, metrics.columns]);
  const shouldVirtualize = hydrated && characters.length > VIRTUALIZATION_THRESHOLD;
  const rowVirtualizer = useWindowVirtualizer<HTMLDivElement>({
    count: rows.length,
    estimateSize: () => metrics.rowHeightPx,
    gap: metrics.gapPx,
    getItemKey: (index) => rows[index]?.[0]?.id ?? index,
    overscan: 2,
    scrollMargin: metrics.scrollMargin,
    enabled: shouldVirtualize && rows.length > 0,
  });

  useEffect(() => {
    if (freezeMeasurements) return;
    rowVirtualizer.measure();
  }, [freezeMeasurements, metrics.columns, metrics.gapPx, metrics.rowHeightPx, rowVirtualizer]);
  const gridStyle: VirtualGridStyle = {
    '--virtual-grid-columns': String(metrics.columns),
  };

  if (!shouldVirtualize) {
    const staticCharacters = hydrated
      ? characters
      : characters.slice(0, INITIAL_STATIC_CARD_COUNT);

    return (
      <section ref={gridRef} className="c-character-virtual-grid c-character-virtual-grid--static l-character-grid" aria-label="人物列表" style={gridStyle}>
        {staticCharacters.map((character, index) => (
          <CharacterCard
            key={character.id}
            character={character}
            version={version}
            favorite={favoriteNames.has(character.name)}
            onToggleFavorite={onToggleFavorite}
            onOpen={onOpen}
            onPrefetch={onPrefetch}
            portraitVariant={portraitVariant}
            routeTarget={getRouteTarget?.(character)}
            imageLoading={index < metrics.columns ? 'eager' : 'lazy'}
          />
        ))}
      </section>
    );
  }

  const virtualRows = rowVirtualizer.getVirtualItems();

  return (
    <section ref={gridRef} className="c-character-virtual-grid" aria-label="人物列表" style={gridStyle}>
      <div className="c-character-virtual-grid__spacer" style={{ height: `${rowVirtualizer.getTotalSize()}px` }}>
        {virtualRows.map((virtualRow) => {
          const row = rows[virtualRow.index] ?? [];
          const rowStyle: VirtualGridStyle = {
            '--virtual-row-start': `${virtualRow.start - rowVirtualizer.options.scrollMargin}px`,
          };

          return (
            <div
              key={virtualRow.key}
              ref={freezeMeasurements ? undefined : rowVirtualizer.measureElement}
              className="c-character-virtual-grid__row"
              data-index={virtualRow.index}
              style={rowStyle}
            >
              <div className="c-character-virtual-grid__row-grid">
                {row.map((character) => (
                  <CharacterCard
                    key={character.id}
                    character={character}
                    version={version}
                    favorite={favoriteNames.has(character.name)}
                    onToggleFavorite={onToggleFavorite}
                    onOpen={onOpen}
                    onPrefetch={onPrefetch}
                    portraitVariant={portraitVariant}
                    routeTarget={getRouteTarget?.(character)}
                    imageLoading={virtualRow.index === 0 ? 'eager' : 'lazy'}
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
