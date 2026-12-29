'use client';
import { messages } from "./messages";
import { useTranslations } from '@daoyuan/i18n/react';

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
import { defaultRangeExtractor, type VirtualItem } from '@tanstack/react-virtual';
import { flushSync } from 'react-dom';

import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Flame } from 'lucide-react';
import { CharacterCard, type CardApplause, type CharacterCardRouteTarget } from "./CharacterCard";
import { INITIAL_STATIC_CARD_COUNT } from "./grid-window";
import { revealDelayMs } from '@daoyuan/ui/reveal';
import { GALLERY_REVEAL_TIMING, galleryRevealDelay } from './gallery-reveal';
import { resolveGridGeometry } from '@daoyuan/ui/grid-geometry';
import { useAppRouterWindowVirtualizer } from '@daoyuan/ui/window-virtualizer';
import { useAppEntranceReadiness } from '@daoyuan/ui/app-entrance';
import { useHydrated } from '@daoyuan/ui/use-hydrated';
import { chunkRows, gridMetricsChanged, GRID_METRIC_DELTA, readCssLength, type GridMetrics } from '@/shared/shell/grid-metrics';
import type { WikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import { DEFAULT_PORTRAIT_PREFERENCES, type PortraitPreferences } from '@/features/preferences/preferences';
import type { GalleryCharacter, GallerySource } from '@/features/gallery/gallery';
import { gallerySourceKey } from '@/features/gallery/gallery-source';
import type { DecodedImageHandoff } from '@/shared/character/portrait';

interface VirtualizedCharacterGridProps {
  CardApplause?: CardApplause;
  characters: GalleryCharacter[];
  source: GallerySource;
  favoriteIds: Set<WikiEntryId>;
  onToggleFavorite: (id: WikiEntryId) => void;
  onOpen: (character: GalleryCharacter, handoff?: DecodedImageHandoff) => void;
  onRouteIntent?: (target: CharacterCardRouteTarget) => void;
  freezeMeasurements?: boolean;
  layoutKey?: string;
  portraitPreferences?: PortraitPreferences;
  getRouteTarget?: (character: GalleryCharacter) => CharacterCardRouteTarget;
  /** Leading characters framed as the previous week's Top; they fit the first row. */
  featuredCount?: number;
  /** Cards of an order that is about to be replaced load no portraits. */
  deferImages?: boolean;
  onColumnCountChange?: (columns: number) => void;
}

type CharacterGridMetrics = GridMetrics & {
  cardWidthPx: number;
  /** In-flow featured chrome only (padding-start + padding-end). Inter-row pitch uses gapPx. */
  featuredRowChromePx: number;
  scrollMargin: number;
};

/** A row placed in the grid: from the virtualizer's window, or the static first screen. */
type LaidOutRow = Readonly<Pick<VirtualItem, 'index' | 'key' | 'start'>>;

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
/** Measurements by gallery, so a modal's frozen background keeps its own gallery's geometry. */
const gridMetricsCache = new Map<string, CharacterGridMetrics>();
/** The mounted cards; both FLIP paths and the order signal read this one set. */
const CARD_ELEMENTS = '.c-character-card';

/**
 * Cards relative to the grid origin. A card sits inside a transformed host, so
 * the host's visual rect plus the card's own untransformed offset gives the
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

function cardTransitionName(source: GallerySource, character: GalleryCharacter): string {
  return gridItemTransitionName('wiki-card', `${gallerySourceKey(source)}:${character.entryId}`);
}

function FeaturedRowMarker({ count }: Readonly<{ count: number }>) {
  const t = useTranslations(messages);
  return (
    <span className="c-character-virtual-grid__featured-label c-app-entrance__frame-label" aria-hidden="true">
      <Flame aria-hidden="true" />
      <span className="c-character-virtual-grid__featured-label-text">
        {t('previousWeekTop', { p0: count })}
      </span>
    </span>
  );
}

function hasMetricChanged(current: CharacterGridMetrics, next: CharacterGridMetrics): boolean {
  return gridMetricsChanged(current, next)
    || Math.abs(current.cardWidthPx - next.cardWidthPx) > GRID_METRIC_DELTA
    || Math.abs(current.featuredRowChromePx - next.featuredRowChromePx) > GRID_METRIC_DELTA;
}

function withRowHeight(metrics: CharacterGridMetrics, rowHeightPx: number): CharacterGridMetrics {
  return Math.abs(rowHeightPx - metrics.rowHeightPx) > GRID_METRIC_DELTA ? { ...metrics, rowHeightPx } : metrics;
}

function measureGrid(element: HTMLElement): CharacterGridMetrics {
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

/**
 * Memoized: the Gallery re-renders on every keystroke of its search field,
 * while the grid's props follow the deferred query.
 */
export const VirtualizedCharacterGrid = memo(function VirtualizedCharacterGrid({
  CardApplause,
  characters,
  source,
  favoriteIds,
  onToggleFavorite,
  onOpen,
  onRouteIntent,
  freezeMeasurements = false,
  layoutKey,
  portraitPreferences = DEFAULT_PORTRAIT_PREFERENCES,
  getRouteTarget,
  featuredCount = 0,
  deferImages = false,
  onColumnCountChange,
}: VirtualizedCharacterGridProps) {
  const t = useTranslations(messages);
  const gridRef = useRef<HTMLElement | null>(null);
  const reportedColumnCountRef = useRef<number | null>(null);
  const previousFrames = useRef<Map<string | HTMLElement, GridFrame> | null>(null);
  const motions = useRef(new Map<HTMLElement, GridMotion>());
  const retainedNames = useRef<string[]>([]);
  const [reflowing, setReflowing] = useState(false);
  const hydrated = useHydrated();
  const sourceKey = gallerySourceKey(source);
  const cachedMetrics = freezeMeasurements ? gridMetricsCache.get(sourceKey) : undefined;
  const [measured, setMeasured] = useState(() => cachedMetrics !== undefined);
  const columnsMeasured = measured || cachedMetrics !== undefined;
  const [metrics, setMetrics] = useState<CharacterGridMetrics>(() => ({
    columns: cachedMetrics?.columns ?? 1,
    cardWidthPx: cachedMetrics?.cardWidthPx ?? DEFAULT_GRID_CARD_MIN_REM * 16,
    gapPx: cachedMetrics?.gapPx ?? DEFAULT_GRID_GAP_REM * 16,
    rowHeightPx: cachedMetrics?.rowHeightPx ?? (DEFAULT_GRID_CARD_MIN_REM * CARD_IMAGE_HEIGHT_RATIO + DEFAULT_CARD_BODY_HEIGHT_REM) * 16,
    featuredRowChromePx: cachedMetrics?.featuredRowChromePx ?? DEFAULT_FEATURED_ROW_CHROME_REM * 16,
    scrollMargin: cachedMetrics?.scrollMargin ?? 0,
  }));

  useLayoutEffect(() => {
    if (!gridRef.current) return undefined;
    const element = gridRef.current;
    const reportColumnCount = (columns: number) => {
      if (!onColumnCountChange || reportedColumnCountRef.current === columns) return;
      reportedColumnCountRef.current = columns;
      onColumnCountChange(columns);
    };

    if (cachedMetrics) reportColumnCount(cachedMetrics.columns);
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
      gridMetricsCache.set(sourceKey, next);
      reportColumnCount(next.columns);
      setMeasured(true);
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
  }, [cachedMetrics, characters.length, freezeMeasurements, layoutKey, onColumnCountChange, sourceKey]);

  const rows = useMemo(() => chunkRows(characters, metrics.columns), [characters, metrics.columns]);
  const shouldVirtualize = hydrated && characters.length > VIRTUALIZATION_THRESHOLD;
  const indexByName = useMemo(() => new Map(characters.map((character, index) => (
    [cardTransitionName(source, character), index]
  ))), [characters, source]);
  const rangeExtractor = useCallback<typeof defaultRangeExtractor>((range) => (
    reflowing ? [...new Set([...defaultRangeExtractor(range), ...retainedNames.current.flatMap((name) => {
      const index = indexByName.get(name);
      return index === undefined ? [] : [Math.floor(index / metrics.columns)];
    })])].sort((a, b) => a - b) : defaultRangeExtractor(range)
  ), [indexByName, metrics.columns, reflowing]);
  const estimateSize = useCallback((index: number) => (
    metrics.rowHeightPx + (index === 0 && featuredCount > 0 ? metrics.featuredRowChromePx : 0)
  ), [featuredCount, metrics.featuredRowChromePx, metrics.rowHeightPx]);
  const getItemKey = useCallback((index: number) => rows[index]?.[0]?.entryId ?? index, [rows]);
  const {
    isActive: isVirtualizing,
    virtualItems: virtualRows,
    totalSize,
    isScrolling,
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
  // Mount and measure behind the preloader before the static first screen is
  // replaced. A modal's frozen background does not own document readiness.
  useAppEntranceReadiness({
    ready: freezeMeasurements || (columnsMeasured && (!shouldVirtualize || isVirtualizing)),
  });
  // TanStack only exposes this as a mutable Virtualizer instance field (not a
  // hook option). Assign during render so it is active before measureElement
  // runs. Row zero intentionally changes between ordinary and
  // featured chrome; default above-viewport compensation would rewrite
  // window.scrollY on presentation-only remeasures.
  // oxlint-disable-next-line react/immutability -- TanStack exposes this instance callback only as a mutable field; it must be installed before measurement refs run.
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
    featuredCount > 0,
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

  useLayoutEffect(() => {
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

  // Every card shares one height at a given column width. Read it once the new width is committed: transformed
  // visual bounds are not layout measurements, and the rows below are placed from it before this frame paints.
  useLayoutEffect(() => {
    if (freezeMeasurements) return;
    const height = gridRef.current?.querySelector<HTMLElement>('.c-character-card')?.offsetHeight;
    if (height) setMetrics((current) => withRowHeight(current, height));
  }, [freezeMeasurements, metrics.cardWidthPx, metrics.columns]);

  // Text zoom and late styles change it without a new width. The observer reports the first mounted card's size
  // from the frame's own layout, so following the window while scrolling forces none.
  const firstVisibleKey = virtualRows[0]?.key;
  useLayoutEffect(() => {
    if (freezeMeasurements || typeof ResizeObserver === 'undefined') return undefined;
    const card = gridRef.current?.querySelector<HTMLElement>('.c-character-card');
    if (!card) return undefined;
    const observer = new ResizeObserver(([entry]) => {
      const height = entry?.borderBoxSize[0]?.blockSize;
      if (height) setMetrics((current) => withRowHeight(current, height));
    });
    observer.observe(card);
    return () => observer.disconnect();
  }, [firstVisibleKey, freezeMeasurements]);

  useLayoutEffect(() => {
    if (!freezeMeasurements) gridMetricsCache.set(sourceKey, metrics);
  }, [freezeMeasurements, metrics, sourceKey]);

  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!reflowing || !grid || freezeMeasurements) return;
    animateGridFrames(grid, captureCardTargets(grid), previousFrames.current, motions.current);
    previousFrames.current = null;
  });

  // A reorder uses one FLIP animation to move cards from their old to new positions.
  // Sidebar width changes use observeGridResize; the background grid freezes during
  // route modals, so neither path should animate in that state.
  const reorderBaseline = useGridReorderFlip({
    grid: gridRef,
    items: characters,
    itemSelector: CARD_ELEMENTS,
    targets: captureCardTargets,
    motions,
    suspended: !columnsMeasured || reflowing || freezeMeasurements,
  });

  // Before the virtualizer publishes its window, the grid lays out the
  // first-screen rows itself with the virtualizer's own geometry (estimated
  // row sizes plus the gap from the grid origin), into the same hosts. The
  // switch to the virtual window then changes neither the tree nor a card's
  // position or the grid's height, so no card remounts or moves.
  // Before hydration, and for a list the virtualizer will window, only the
  // first screen is rendered. Server markup cannot know its columns: the same
  // hosts then flow in the stylesheet's responsive grid until measured.
  const limitToFirstScreen = !hydrated || shouldVirtualize;
  const staticRowCount = useMemo(() => {
    if (!limitToFirstScreen) return rows.length;
    return Math.min(rows.length, Math.ceil(INITIAL_STATIC_CARD_COUNT / Math.max(metrics.columns, 1)));
  }, [limitToFirstScreen, metrics.columns, rows.length]);
  // Unmeasured columns are a pre-paint guess; only measured geometry lays out the whole list.
  const staticLayoutCount = shouldVirtualize && columnsMeasured ? rows.length : staticRowCount;
  const staticLayout = useMemo(() => {
    const items: LaidOutRow[] = [];
    let start = metrics.scrollMargin;
    let end = start;
    for (let index = 0; index < staticLayoutCount; index += 1) {
      const size = estimateSize(index);
      if (index < staticRowCount) items.push({ index, key: getItemKey(index), start });
      end = start + size;
      start = end + metrics.gapPx;
    }
    return { items, totalSize: Math.max(end - metrics.scrollMargin, 0) };
  }, [estimateSize, getItemKey, metrics.gapPx, metrics.scrollMargin, staticLayoutCount, staticRowCount]);
  const laidOutRows: readonly LaidOutRow[] = isVirtualizing ? virtualRows : staticLayout.items;
  const contentSize = isVirtualizing ? totalSize : staticLayout.totalSize;

  const featuredVirtualRow = featuredCount > 0 ? laidOutRows.find((row) => row.index === 0) : undefined;
  const featuredCharacters = featuredVirtualRow ? characters.slice(0, featuredCount) : [];
  const renderCharacter = (character: GalleryCharacter, firstRow: boolean, revealRow: number, revealColumn: number) => (
    <CharacterCard character={character} source={source} CardApplause={CardApplause}
      transitionName={cardTransitionName(source, character)}
      revealDelay={galleryRevealDelay(revealRow, revealColumn)}
      entranceDelay={revealDelayMs(revealRow * metrics.columns + revealColumn)}
      favorite={favoriteIds.has(character.entryId)} onToggleFavorite={onToggleFavorite}
      onOpen={onOpen} onRouteIntent={onRouteIntent} portraitPreferences={portraitPreferences}
      getRouteTarget={getRouteTarget} deferImage={deferImages} imageLoading={firstRow ? 'eager' : 'lazy'} />
  );

  return (
    <section ref={gridRef} className="c-character-virtual-grid" aria-label={t('characterList')}
      data-scrolling={isScrolling ? '' : undefined} style={GALLERY_REVEAL_TIMING as CSSProperties}>
      {reorderBaseline}
      <div className={columnsMeasured ? 'c-character-virtual-grid__spacer' : 'l-character-grid'}
        style={columnsMeasured ? { height: `${contentSize}px` } : undefined}>
        {featuredVirtualRow ? (
          <div className="c-character-virtual-grid__featured-group c-app-entrance__frame"
            role="group" aria-label={t('featuredCharacterCount', { p0: t('previousWeekTop', { p0: featuredCount }), p1: featuredCount })}
            style={{
              '--featured-columns': featuredCount,
              width: `${featuredCount * metrics.cardWidthPx + (featuredCount - 1) * metrics.gapPx}px`,
              transform: `translateY(calc(${featuredVirtualRow.start - metrics.scrollMargin}px + var(--featured-row-padding-block-start)))`,
            } as CSSProperties}>
            <FeaturedRowMarker count={featuredCount} />
            {featuredCharacters.map((character, column) => (
              <div key={character.entryId}>{renderCharacter(character, true, 0, column)}</div>
            ))}
          </div>
        ) : null}
        {laidOutRows.flatMap((virtualRow) => {
          const row = rows[virtualRow.index];
          if (!row) return [];
          const start = virtualRow.start - metrics.scrollMargin;
          const featured = virtualRow.index === 0 ? featuredCount : 0;
          return row.slice(featured).map((character, offset) => {
            const column = featured + offset;
            return (
              <div key={character.entryId} className="c-character-virtual-grid__item"
                style={columnsMeasured ? { width: `${metrics.cardWidthPx}px`,
                  transform: `translate(${column * (metrics.cardWidthPx + metrics.gapPx)}px, calc(${start}px + ${featured > 0 ? 'var(--featured-row-padding-block-start)' : '0px'}))` } : undefined}>
                {renderCharacter(character, virtualRow.index === 0, virtualRow.index, column)}
              </div>
            );
          });
        })}
      </div>
    </section>
  );
});
