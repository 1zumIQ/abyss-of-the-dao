'use client';
import { messages } from './messages';
import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';

import { gridItemTransitionName, isGridReflowActive } from '@daoyuan/ui/grid-reflow';
import {
  animateGridFrames,
  captureSettledFrames,
  observeGridResize,
  useGridReorderFlip,
  type GridFrame,
  type GridMotion,
  type GridTarget,
} from '@daoyuan/ui/live-grid-reflow';
import { defaultRangeExtractor } from '@tanstack/react-virtual';
import { flushSync } from 'react-dom';

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Flame } from 'lucide-react';
import { CharacterCard, type CharacterCardRouteTarget } from './CharacterCard';
import { CharacterCardSkeleton } from './CharacterCardSkeleton';
import { INITIAL_STATIC_CARD_COUNT } from './grid-window';
import { revealDelayMs } from '@daoyuan/ui/reveal';
import { resolveGridGeometry } from '@daoyuan/ui/grid-geometry';
import { LoadingSkeleton } from '@/shared/ui/LoadingSkeleton';
import { APPLAUSE_FEATURED_TOP_LIMIT } from '@daoyuan/catalog/applause/domain/contracts';
import type { VersionKey } from '@daoyuan/catalog/versioning';
import { useAppRouterWindowVirtualizer } from '@daoyuan/ui/window-virtualizer';
import { useHydrated } from '@/shared/ui/useHydrated';
import {
  DEFAULT_PORTRAIT_PREFERENCES,
  type PortraitPreferences,
} from '@/modules/catalog/preferences/domain';
import type {
  GalleryCharacter,
  GalleryFeaturedRow,
} from '@/modules/catalog/gallery/contracts';
import type { DecodedImageHandoff } from '@/modules/catalog/character/contracts';

interface VirtualizedCharacterGridProps {
  characters: GalleryCharacter[];
  version: VersionKey;
  favoriteNames: Set<string>;
  onToggleFavorite: (name: string) => void;
  onOpen: (character: GalleryCharacter, handoff?: DecodedImageHandoff) => void;
  onRouteIntent?: (target: CharacterCardRouteTarget) => void;
  freezeMeasurements?: boolean;
  layoutKey?: string;
  portraitPreferences?: PortraitPreferences;
  getRouteTarget?: (character: GalleryCharacter) => CharacterCardRouteTarget;
  featuredRow?: GalleryFeaturedRow;
  onColumnCountChange?: (columns: number) => void;
}

type GridMetrics = {
  columns: number;
  cardWidthPx: number;
  gapPx: number;
  rowHeightPx: number;
  /** In-flow featured chrome only (padding-start + padding-end). Inter-row pitch uses gapPx. */
  featuredRowChromePx: number;
  scrollMargin: number;
};

type VirtualGridStyle = CSSProperties & {
  '--virtual-grid-columns'?: string;
  '--virtual-card-width'?: string;
  '--virtual-row-start'?: string;
};

type LoadingGridRow = {
  kind: 'loading';
};

type CharacterGridRow = {
  kind: 'characters';
  characters: GalleryCharacter[];
  characterRowIndex: number;
};

type GridRow = LoadingGridRow | CharacterGridRow;
type ReadyFeaturedRow = Extract<GalleryFeaturedRow, { state: 'ready' }>;

interface CharacterRowGridProps {
  row: GridRow;
  columns: number;
  columnsMeasured: boolean;
  /** Featured slots a loading row stands in with; 0 renders no group and no frame. */
  loadingFeaturedSlots: number;
  featuredRow?: ReadyFeaturedRow;
  version: VersionKey;
  favoriteNames: Set<string>;
  onToggleFavorite: (name: string) => void;
  onOpen: (character: GalleryCharacter, handoff?: DecodedImageHandoff) => void;
  onRouteIntent?: (target: CharacterCardRouteTarget) => void;
  portraitPreferences: PortraitPreferences;
  getRouteTarget?: (character: GalleryCharacter) => CharacterCardRouteTarget;
}

const VIRTUALIZATION_THRESHOLD = INITIAL_STATIC_CARD_COUNT;
const DEFAULT_GRID_CARD_MIN_REM = 11.125;
const DEFAULT_GRID_GAP_REM = 1;
const DEFAULT_CARD_BODY_HEIGHT_REM = 7.75;
/** Matches --featured-row-padding-block-start */
const DEFAULT_FEATURED_PADDING_START_REM = 1.125;
/** Matches --featured-row-padding-block-end / --featured-frame-inset-block */
const DEFAULT_FEATURED_PADDING_END_REM = 0.5;
const DEFAULT_FEATURED_ROW_CHROME_REM = DEFAULT_FEATURED_PADDING_START_REM + DEFAULT_FEATURED_PADDING_END_REM;
const CARD_IMAGE_HEIGHT_RATIO = 1.5;
const METRIC_DELTA = 0.5;
const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
const gridMetricsCache = new Map<VersionKey, GridMetrics>();
/** The mounted cards; both FLIP paths and the order signal read this one set. */
const CARD_ELEMENTS = '.c-character-card';

/**
 * Cards relative to the grid origin. Both layouts read the same way: in the
 * virtualized branch a card sits inside a transformed row wrapper, so the
 * wrapper's visual rect plus the card's own untransformed offset gives the
 * position the user sees. The sidebar reflow and the order-change reflow must
 * share this — two different geometries would tween cards toward the other
 * path's target.
 */
function captureCardTargets(grid: HTMLElement): GridTarget[] {
  const origin = grid.getBoundingClientRect();
  return Array.from(grid.querySelectorAll<HTMLElement>(CARD_ELEMENTS), (element) => {
    const parent = element.offsetParent?.getBoundingClientRect() ?? origin;
    return {
      element,
      x: parent.x + element.offsetLeft - origin.x,
      y: parent.y + element.offsetTop - origin.y,
      width: element.offsetWidth,
      transformX: 0,
      transformY: 0,
    };
  });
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

/**
 * Featured chrome is the sum of in-flow block paddings only.
 * Inter-row spacing is owned exclusively by --character-grid-gap so featured
 * rows share the same pitch as ordinary rows.
 */
function measureFeaturedRowChromePx(style: CSSStyleDeclaration): number {
  const paddingStartPx = readCssLength(
    style,
    '--featured-row-padding-block-start',
    DEFAULT_FEATURED_PADDING_START_REM,
  );
  const paddingEndPx = readCssLength(
    style,
    '--featured-row-padding-block-end',
    DEFAULT_FEATURED_PADDING_END_REM,
  );
  return paddingStartPx + paddingEndPx;
}

function chunkCharacters(characters: GalleryCharacter[], columns: number): GalleryCharacter[][] {
  const rows: GalleryCharacter[][] = [];
  const safeColumns = Math.max(1, columns);

  for (let index = 0; index < characters.length; index += safeColumns) {
    rows.push(characters.slice(index, index + safeColumns));
  }

  return rows;
}

function buildGridRows(
  characters: GalleryCharacter[],
  columns: number,
  includeLoadingRow: boolean,
): GridRow[] {
  const characterRows = chunkCharacters(characters, columns).map((row, characterRowIndex) => ({
    kind: 'characters' as const,
    characters: row,
    characterRowIndex,
  }));

  return includeLoadingRow
    ? [{ kind: 'loading' }, ...characterRows]
    : characterRows;
}

function resolveFeaturedRowForRow(
  row: GridRow,
  featuredRow: GalleryFeaturedRow | undefined,
): ReadyFeaturedRow | undefined {
  if (row.kind !== 'characters' || row.characterRowIndex !== 0) return undefined;
  if (featuredRow?.state !== 'ready' || featuredRow.count <= 0) return undefined;
  return featuredRow;
}

function isFeaturedCharacterRow(
  row: GridRow | undefined,
  hasFeaturedCharacterRow: boolean,
): boolean {
  return Boolean(
    hasFeaturedCharacterRow
    && row?.kind === 'characters'
    && row.characterRowIndex === 0,
  );
}

function featuredRowLabel(source: ReadyFeaturedRow['source'], count: number, locale: Locale = DEFAULT_LOCALE): string {
  return source === 'previous' ? translate(messages, locale, 'previousWeekTop', { p0: count }) : translate(messages, locale, 'currentWeekTop', { p0: count });
}

function FeaturedRowMarker({ source, count }: Pick<ReadyFeaturedRow, 'source' | 'count'>) {
  const { locale } = useLocale();
  return (
    <span className="c-character-virtual-grid__featured-label" aria-hidden="true">
      <Flame aria-hidden="true" />
      <span className="c-character-virtual-grid__featured-label-text">
        {featuredRowLabel(source, count, locale)}
      </span>
    </span>
  );
}

function FeaturedRowLabelPlaceholder() {
  return (
    <span className="c-character-virtual-grid__featured-label">
      <LoadingSkeleton className="c-skeleton--featured-label" />
    </span>
  );
}

const CharacterRowGrid = memo(function CharacterRowGrid({
  row,
  columns,
  columnsMeasured,
  loadingFeaturedSlots,
  featuredRow,
  version,
  favoriteNames,
  onToggleFavorite,
  onOpen,
  onRouteIntent,
  portraitPreferences,
  getRouteTarget,
}: CharacterRowGridProps) {
  const t = useTranslations(messages);
  const { locale } = useLocale();
  const isLoading = row.kind === 'loading';
  const characters = isLoading ? [] : row.characters;
  const confirmedFeaturedCount = !isLoading
    ? Math.min(Math.max(featuredRow?.count ?? 0, 0), characters.length)
    : 0;
  // The loading row stands in for the row that replaces it: the same featured
  // span over the same ordinary tail. Slot 0 is the group, so the frame, its
  // label and the row's chrome padding come from one shared geometry.
  const featuredSlots = isLoading ? loadingFeaturedSlots : confirmedFeaturedCount;
  const slotCount = isLoading
    ? (columnsMeasured ? columns : INITIAL_STATIC_CARD_COUNT)
    : characters.length;
  const isFeatured = featuredSlots > 0;
  const featuredLabel = featuredRow
    ? featuredRowLabel(featuredRow.source, confirmedFeaturedCount, locale)
    : '';
  const className = [
    'c-character-virtual-grid__row-grid',
    isLoading ? 'c-character-virtual-grid__row-grid--loading' : '',
    isLoading && !columnsMeasured ? 'c-character-virtual-grid__row-grid--unmeasured' : '',
    isFeatured ? 'c-character-virtual-grid__row-grid--featured' : '',
  ].filter(Boolean).join(' ');

  // Reveal delay increases by grid index; loading rows have no character index.
  const revealIndexBase = (row.kind === 'characters' ? row.characterRowIndex : 0) * columns;
  const renderCard = (character: GalleryCharacter, slotIndex: number) => (
    <CharacterCard key={character.id} character={character}
      transitionName={gridItemTransitionName('wiki-card', `${version}:${character.id}`)}
      revealDelay={revealDelayMs(revealIndexBase + slotIndex)}
      version={version} favorite={favoriteNames.has(character.name)}
      onToggleFavorite={onToggleFavorite} onOpen={onOpen} onRouteIntent={onRouteIntent}
      portraitPreferences={portraitPreferences} getRouteTarget={getRouteTarget}
      imageLoading={!isLoading && row.characterRowIndex === 0 ? 'eager' : 'lazy'} />
  );
  const renderSlots = (count: number, offset: number) => (isLoading
    ? Array.from({ length: count }, (_, index) => (
      <CharacterCardSkeleton key={offset + index} index={offset + index} />
    ))
    : characters.slice(offset, offset + count).map((character, index) => renderCard(character, offset + index)));

  return (
    <div className={className} aria-hidden={isLoading ? 'true' : undefined}>
      {isFeatured ? (
        <div className="c-character-virtual-grid__featured-group"
          role={isLoading ? undefined : 'group'}
          aria-label={isLoading ? undefined : t('featuredCharacterCount', { p0: featuredLabel, p1: featuredSlots })}
          style={{ gridColumn: `span ${featuredSlots}`, '--featured-columns': featuredSlots } as CSSProperties}>
          {isLoading ? <FeaturedRowLabelPlaceholder />
            : featuredRow ? <FeaturedRowMarker source={featuredRow.source} count={featuredSlots} />
              : null}
          {renderSlots(featuredSlots, 0)}
        </div>
      ) : null}
      {renderSlots(slotCount - featuredSlots, featuredSlots)}
    </div>
  );
});

function hasMetricChanged(current: GridMetrics, next: GridMetrics): boolean {
  return (
    current.columns !== next.columns
    || Math.abs(current.cardWidthPx - next.cardWidthPx) > METRIC_DELTA
    || Math.abs(current.gapPx - next.gapPx) > METRIC_DELTA
    || Math.abs(current.rowHeightPx - next.rowHeightPx) > METRIC_DELTA
    || Math.abs(current.featuredRowChromePx - next.featuredRowChromePx) > METRIC_DELTA
    || Math.abs(current.scrollMargin - next.scrollMargin) > METRIC_DELTA
  );
}

function measureGrid(element: HTMLElement): GridMetrics {
  const style = window.getComputedStyle(element);
  const width = element.getBoundingClientRect().width || element.offsetWidth || window.innerWidth;
  const gapPx = readCssLength(style, '--character-grid-gap', DEFAULT_GRID_GAP_REM);
  const cardMinPx = readCssLength(style, '--character-grid-card-min', DEFAULT_GRID_CARD_MIN_REM);
  const bodyHeightPx = readCssLength(style, '--character-card-body-height', DEFAULT_CARD_BODY_HEIGHT_REM);
  const featuredRowChromePx = measureFeaturedRowChromePx(style);
  const geometry = resolveGridGeometry({ width, cardMinPx, gapPx });
  const columns = geometry.columns;
  const cardWidth = Math.max(cardMinPx, geometry.columnWidth);
  const card = element.querySelector<HTMLElement>('.c-character-card');
  const measuredCardHeight = card?.offsetHeight || card?.getBoundingClientRect().height;
  const rowHeightPx = measuredCardHeight && measuredCardHeight > 0
    ? measuredCardHeight
    : cardWidth * CARD_IMAGE_HEIGHT_RATIO + bodyHeightPx;
  const scrollMargin = element.getBoundingClientRect().top + window.scrollY;

  return {
    columns,
    cardWidthPx: cardWidth,
    gapPx,
    rowHeightPx,
    featuredRowChromePx,
    scrollMargin,
  };
}

export function VirtualizedCharacterGrid({
  characters,
  version,
  favoriteNames,
  onToggleFavorite,
  onOpen,
  onRouteIntent,
  freezeMeasurements = false,
  layoutKey,
  portraitPreferences = DEFAULT_PORTRAIT_PREFERENCES,
  getRouteTarget,
  featuredRow,
  onColumnCountChange,
}: VirtualizedCharacterGridProps) {
  const t = useTranslations(messages);
  const { locale } = useLocale();
  const gridRef = useRef<HTMLElement | null>(null);
  const reportedColumnCountRef = useRef<number | null>(null);
  const previousFrames = useRef<Map<string | HTMLElement, GridFrame> | null>(null);
  const motions = useRef(new Map<HTMLElement, GridMotion>());
  const retainedNames = useRef<string[]>([]);
  const [reflowing, setReflowing] = useState(false);
  const hydrated = useHydrated();
  const cachedMetrics = freezeMeasurements ? gridMetricsCache.get(version) : undefined;
  const [columnsMeasured, setColumnsMeasured] = useState(() => cachedMetrics !== undefined);
  const [metrics, setMetrics] = useState<GridMetrics>(() => ({
    columns: cachedMetrics?.columns ?? 1,
    cardWidthPx: cachedMetrics?.cardWidthPx ?? DEFAULT_GRID_CARD_MIN_REM * 16,
    gapPx: cachedMetrics?.gapPx ?? DEFAULT_GRID_GAP_REM * 16,
    rowHeightPx: cachedMetrics?.rowHeightPx ?? (DEFAULT_GRID_CARD_MIN_REM * CARD_IMAGE_HEIGHT_RATIO + DEFAULT_CARD_BODY_HEIGHT_REM) * 16,
    featuredRowChromePx: cachedMetrics?.featuredRowChromePx ?? DEFAULT_FEATURED_ROW_CHROME_REM * 16,
    scrollMargin: cachedMetrics?.scrollMargin ?? 0,
  }));

  useBrowserLayoutEffect(() => {
    if (!hydrated || !gridRef.current) return undefined;
    const element = gridRef.current;
    const reportColumnCount = (columns: number) => {
      if (!onColumnCountChange || reportedColumnCountRef.current === columns) return;
      reportedColumnCountRef.current = columns;
      onColumnCountChange(columns);
    };

    if (cachedMetrics) {
      reportColumnCount(cachedMetrics.columns);
      setColumnsMeasured(true);
    }
    if (freezeMeasurements) return undefined;

    const updateMetrics = (animate = false) => {
      if (animate) {
        previousFrames.current = captureSettledFrames(
          element,
          element.querySelectorAll<HTMLElement>(CARD_ELEMENTS),
          motions.current,
        );
      }
      const next = measureGrid(element);
      gridMetricsCache.set(version, next);
      reportColumnCount(next.columns);
      setColumnsMeasured(true);
      setMetrics((current) => (hasMetricChanged(current, next) ? next : current));
    };

    updateMetrics();
    const frame = window.requestAnimationFrame(() => updateMetrics());
    const activeMotions = motions.current;
    const disconnect = observeGridResize(element, {
      mediaQuery: '(min-width: 45.001rem) and (prefers-reduced-motion: no-preference)',
      measure: (animate) => {
        if (animate) flushSync(() => updateMetrics(true));
        else updateMetrics();
      },
      onStart: () => {
        retainedNames.current = Array.from(element.querySelectorAll<HTMLElement>('.c-character-card'), (card) => card.style.viewTransitionName);
        setReflowing(true);
      },
      onEnd: () => {
        for (const motion of activeMotions.values()) motion.animation.cancel();
        activeMotions.clear();
        previousFrames.current = null;
        retainedNames.current = [];
        setReflowing(false);
      },
    });

    return () => {
      window.cancelAnimationFrame(frame);
      disconnect();
      for (const motion of activeMotions.values()) motion.animation.cancel();
      activeMotions.clear();
    };
  }, [cachedMetrics, characters.length, freezeMeasurements, hydrated, layoutKey, onColumnCountChange, version]);

  const isFeaturedRowLoading = featuredRow?.state === 'loading';
  const hasFeaturedCharacterRow = featuredRow?.state === 'ready' && featuredRow.count > 0;
  // A loading row may only promise the weekly group once the measured columns
  // bound its span; `min(columns, limit)` is that bound, and row 0 owns the
  // frame chrome exactly when it renders the group — placeholder or resolved.
  const loadingFeaturedSlots = isFeaturedRowLoading && columnsMeasured
    ? Math.min(metrics.columns, APPLAUSE_FEATURED_TOP_LIMIT)
    : 0;
  const rowShowsFeaturedGroup = useCallback((row: GridRow | undefined) => (
    row?.kind === 'loading'
      ? loadingFeaturedSlots > 0
      : isFeaturedCharacterRow(row, hasFeaturedCharacterRow)
  ), [hasFeaturedCharacterRow, loadingFeaturedSlots]);
  const rows = useMemo(
    () => buildGridRows(characters, metrics.columns, isFeaturedRowLoading),
    [characters, isFeaturedRowLoading, metrics.columns],
  );
  const shouldVirtualize = hydrated && characters.length > VIRTUALIZATION_THRESHOLD;
  const indexByName = useMemo(() => new Map(characters.map((character, index) => (
    [gridItemTransitionName('wiki-card', `${version}:${character.id}`), index]
  ))), [characters, version]);
  const rangeExtractor = useCallback<typeof defaultRangeExtractor>((range) => (
    reflowing ? [...new Set([...defaultRangeExtractor(range), ...retainedNames.current.flatMap((name) => {
      const index = indexByName.get(name);
      return index === undefined ? [] : [Math.floor(index / metrics.columns) + (isFeaturedRowLoading ? 1 : 0)];
    })])].sort((a, b) => a - b) : defaultRangeExtractor(range)
  ), [indexByName, isFeaturedRowLoading, metrics.columns, reflowing]);
  const estimateSize = useCallback((index: number) => (
    metrics.rowHeightPx + (rowShowsFeaturedGroup(rows[index]) ? metrics.featuredRowChromePx : 0)
  ), [metrics.featuredRowChromePx, metrics.rowHeightPx, rowShowsFeaturedGroup, rows]);
  const getItemKey = useCallback((index: number) => {
    const row = rows[index];
    if (!row) return index;
    return row.kind === 'loading' ? 'featured-loading' : row.characters[0]?.id ?? index;
  }, [rows]);
  const {
    isActive: isVirtualizing,
    virtualizer: rowVirtualizer,
  } = useAppRouterWindowVirtualizer<HTMLDivElement>({
    count: rows.length,
    estimateSize,
    gap: metrics.gapPx,
    getItemKey,
    rangeExtractor,
    overscan: 2,
    scrollMargin: metrics.scrollMargin,
    enabled: shouldVirtualize && rows.length > 0,
  });
  // TanStack only exposes this as a mutable Virtualizer instance field (not a
  // hook option). Assign during render so it is active before measureElement
  // runs. Row zero intentionally changes between skeleton, ordinary, and
  // featured chrome; default above-viewport compensation would rewrite
  // window.scrollY on presentation-only remeasures.
  // eslint-disable-next-line react-hooks/immutability -- TanStack Virtual instance config API
  rowVirtualizer.shouldAdjustScrollPositionOnItemSizeChange = (
    item,
    _delta,
    instance,
  ) => {
    if (item.index === 0 || isGridReflowActive()) return false;
    return item.start < (instance.scrollOffset ?? 0)
      && instance.scrollDirection !== 'backward';
  };

  const rowMeasurementKey = [
    rowShowsFeaturedGroup(rows[0]),
    metrics.columns,
    metrics.featuredRowChromePx,
    metrics.gapPx,
    metrics.rowHeightPx,
    isVirtualizing,
    rows.length,
  ].join(':');
  const lastRowMeasurementRef = useRef<{
    key: string;
    virtualizer: typeof rowVirtualizer;
  } | null>(null);

  useBrowserLayoutEffect(() => {
    if (freezeMeasurements) return;

    const lastMeasurement = lastRowMeasurementRef.current;
    if (
      lastMeasurement?.key === rowMeasurementKey
      && lastMeasurement.virtualizer === rowVirtualizer
    ) return;

    rowVirtualizer.measure();
    lastRowMeasurementRef.current = {
      key: rowMeasurementKey,
      virtualizer: rowVirtualizer,
    };
  }, [
    freezeMeasurements,
    rowMeasurementKey,
    rowVirtualizer,
  ]);
  const gridStyle: VirtualGridStyle = {
    '--virtual-grid-columns': String(metrics.columns),
    '--virtual-card-width': `${metrics.cardWidthPx}px`,
  };

  const firstVisibleKey = rowVirtualizer.getVirtualItems()[0]?.key;
  useBrowserLayoutEffect(() => {
    if (freezeMeasurements) return;
    const card = gridRef.current?.querySelector<HTMLElement>('.c-character-card');
    // Transformed visual bounds are not layout measurements. Read the current
    // border box after committing the new fixed column width.
    if (!card) return;
    const measureHeight = () => {
      const height = card.offsetHeight;
      if (height) setMetrics((current) => Math.abs(height - current.rowHeightPx) > METRIC_DELTA
        ? { ...current, rowHeightPx: height } : current);
    };
    measureHeight();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measureHeight);
    observer?.observe(card);
    return () => observer?.disconnect();
  }, [firstVisibleKey, freezeMeasurements, metrics.cardWidthPx, metrics.columns]);

  useBrowserLayoutEffect(() => {
    if (!freezeMeasurements) gridMetricsCache.set(version, metrics);
  }, [freezeMeasurements, metrics, version]);

  useBrowserLayoutEffect(() => {
    const grid = gridRef.current;
    if (!reflowing || !grid || freezeMeasurements) return;
    animateGridFrames(grid, captureCardTargets(grid), previousFrames.current, motions.current);
    previousFrames.current = null;
  });

  // A reorder uses one FLIP animation to move cards from their old to new positions.
  // Sidebar width changes use observeGridResize; the background grid freezes during
  // route modals, so neither path should animate in that state.
  useGridReorderFlip({
    grid: gridRef,
    items: characters,
    itemSelector: CARD_ELEMENTS,
    targets: captureCardTargets,
    motions,
    suspended: reflowing || freezeMeasurements,
  });

  if (!isVirtualizing) {
    const staticCharacters = hydrated && !shouldVirtualize
      ? characters
      : characters.slice(0, INITIAL_STATIC_CARD_COUNT);
    const staticRows = buildGridRows(staticCharacters, metrics.columns, isFeaturedRowLoading);

    return (
      <section
        ref={gridRef}
        className="c-character-virtual-grid c-character-virtual-grid--static"
        aria-label={t('characterList')}
        aria-busy={isFeaturedRowLoading ? 'true' : undefined}
        style={gridStyle}
      >
        {staticRows.map((row, index) => (
          <div
            key={row.kind === 'loading' ? 'featured-loading' : row.characters[0]?.id ?? index}
            className="c-character-virtual-grid__static-row"
            data-index={index}
          >
            <CharacterRowGrid
              row={row}
              columns={metrics.columns}
              columnsMeasured={columnsMeasured}
              loadingFeaturedSlots={loadingFeaturedSlots}
              featuredRow={resolveFeaturedRowForRow(row, featuredRow)}
              version={version}
              favoriteNames={favoriteNames}
              onToggleFavorite={onToggleFavorite}
              onOpen={onOpen}
              onRouteIntent={onRouteIntent}
              portraitPreferences={portraitPreferences}
              getRouteTarget={getRouteTarget}
            />
          </div>
        ))}
      </section>
    );
  }

  const virtualRows = rowVirtualizer.getVirtualItems();
  const featuredVirtualRow = virtualRows.find((row) => isFeaturedCharacterRow(rows[row.index], hasFeaturedCharacterRow));
  const feature = featuredRow?.state === 'ready' && featuredVirtualRow ? featuredRow : undefined;
  const featuredCharacters = feature && featuredVirtualRow && rows[featuredVirtualRow.index]?.kind === 'characters'
    ? (rows[featuredVirtualRow.index] as CharacterGridRow).characters.slice(0, feature.count)
    : [];
  const renderCharacter = (character: GalleryCharacter, firstRow: boolean, revealIndex: number) => (
    <CharacterCard character={character} version={version}
      transitionName={gridItemTransitionName('wiki-card', `${version}:${character.id}`)}
      revealDelay={revealDelayMs(revealIndex)}
      favorite={favoriteNames.has(character.name)} onToggleFavorite={onToggleFavorite}
      onOpen={onOpen} onRouteIntent={onRouteIntent} portraitPreferences={portraitPreferences}
      getRouteTarget={getRouteTarget} imageLoading={firstRow ? 'eager' : 'lazy'} />
  );

  return (
    <section ref={gridRef} className="c-character-virtual-grid" aria-label={t('characterList')}
      aria-busy={isFeaturedRowLoading ? 'true' : undefined} style={gridStyle}>
      <div className="c-character-virtual-grid__spacer" style={{ height: `${rowVirtualizer.getTotalSize()}px` }}>
        {feature && featuredVirtualRow && featuredCharacters.length > 0 ? (
          <div className="c-character-virtual-grid__featured-group c-character-virtual-grid__featured-group--virtual"
            role="group" aria-label={t('featuredCharacterCount', { p0: featuredRowLabel(feature.source, featuredCharacters.length, locale), p1: featuredCharacters.length })}
            style={{
              '--featured-columns': featuredCharacters.length,
              width: `${featuredCharacters.length * metrics.cardWidthPx + (featuredCharacters.length - 1) * metrics.gapPx}px`,
              transform: `translateY(calc(${featuredVirtualRow.start - metrics.scrollMargin}px + var(--featured-row-padding-block-start)))`,
            } as CSSProperties}>
            <FeaturedRowMarker source={feature.source} count={featuredCharacters.length} />
            {featuredCharacters.map((character, column) => (
              <div key={character.id}>{renderCharacter(character, true, column)}</div>
            ))}
          </div>
        ) : null}
        {virtualRows.flatMap((virtualRow) => {
          const row = rows[virtualRow.index];
          if (!row) return [];
          const start = virtualRow.start - metrics.scrollMargin;
          if (row.kind === 'loading') return [
            <div key="featured-loading" className="c-character-virtual-grid__row"
              style={{ '--virtual-row-start': `${start}px` } as VirtualGridStyle}>
              <CharacterRowGrid row={row} columns={metrics.columns} columnsMeasured={columnsMeasured}
                loadingFeaturedSlots={loadingFeaturedSlots}
                version={version} favoriteNames={favoriteNames} onToggleFavorite={onToggleFavorite}
                onOpen={onOpen} portraitPreferences={portraitPreferences} />
            </div>,
          ];
          const featured = isFeaturedCharacterRow(row, hasFeaturedCharacterRow);
          return row.characters.flatMap((character, column) => {
            if (featured && column < featuredCharacters.length) return [];
            return [
              <div key={character.id} className="c-character-virtual-grid__item"
                style={{ width: `${metrics.cardWidthPx}px`,
                  transform: `translate(${column * (metrics.cardWidthPx + metrics.gapPx)}px, calc(${start}px + ${featured ? 'var(--featured-row-padding-block-start)' : '0px'}))` }}>
                {renderCharacter(character, row.characterRowIndex === 0, row.characterRowIndex * metrics.columns + column)}
              </div>,
            ];
          });
        })}
      </div>
    </section>
  );
}
