'use client';
import { messages } from './messages';
import { useTranslations } from '@daoyuan/i18n/react';

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import type { ReactVirtualizer } from '@tanstack/react-virtual';
import { useAppRouterWindowVirtualizer } from '@daoyuan/ui/window-virtualizer';
import {
  ChangelogCharacterLink,
  resolveChangelogModalRoute,
} from '@/modules/catalog/changelog/modal-opening';
import { ChangelogModalNavigationState } from '@/modules/catalog/changelog/client';
import { useHydrated } from '@/shared/ui/useHydrated';
import {
  VERSION_LABELS,
  type VersionKey,
} from '@daoyuan/catalog/versioning';
import { characterPath } from '@daoyuan/catalog/character/routes';
import { TextAvatar } from '@/modules/catalog/character/ui';
import { ThumbnailImage } from '@/platform/image/client';
import {
  getPreviousChangelogVersion,
  type ChangelogItem,
} from '../internal/changelog-item';

export type { ChangelogItem } from '../internal/changelog-item';

type ChangelogAddedCharacter = ChangelogItem['added'][number];
type ChangelogUpdatedCharacter = ChangelogItem['updated'][number];
type ChangelogCharacterRoute = {
  href: import('next').Route;
  as: import('next').Route;
};

type RowMetrics = {
  columns: number;
  gapPx: number;
  rowHeightPx: number;
  scrollMargin: number;
};

type VirtualRowStyle = CSSProperties & {
  '--changelog-virtual-columns'?: string;
  '--changelog-virtual-row-start'?: string;
};

type RowMeasureOptions = {
  cardMinProperty: string;
  defaultCardMinRem: number;
  rowHeightProperty: string;
  defaultRowHeightRem: number;
  maxColumns?: number;
  forceSingleColumnBelowRem?: number;
};

const TEXT_FIELD_LABELS: Record<string, keyof typeof messages.en> = {
  description: 'description',
  identity: 'identity',
  position: 'location',
  appearance: 'appearance',
  personality: 'personality',
  ability: 'abilities',
  deeds: 'biography',
};

const INITIAL_STATIC_CHARACTER_COUNT = 12;
const VIRTUALIZATION_THRESHOLD = 12;
const DEFAULT_GAP_REM = 1;
const ADDED_CARD_MIN_REM = 13.75;
const ADDED_ROW_HEIGHT_REM = 6;
const UPDATED_CARD_MIN_REM = 20;
const UPDATED_ROW_HEIGHT_REM = 10.5;
const MAX_UPDATED_COLUMNS = 2;
const METRIC_DELTA = 0.5;
const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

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

function chunkItems<T>(items: T[], columns: number): T[][] {
  const rows: T[][] = [];
  const safeColumns = Math.max(1, columns);

  for (let index = 0; index < items.length; index += safeColumns) {
    rows.push(items.slice(index, index + safeColumns));
  }

  return rows;
}

function hasMetricChanged(current: RowMetrics, next: RowMetrics): boolean {
  return (
    current.columns !== next.columns
    || Math.abs(current.gapPx - next.gapPx) > METRIC_DELTA
    || Math.abs(current.rowHeightPx - next.rowHeightPx) > METRIC_DELTA
    || Math.abs(current.scrollMargin - next.scrollMargin) > METRIC_DELTA
  );
}

function measureRows(element: HTMLElement, options: RowMeasureOptions): RowMetrics {
  const style = window.getComputedStyle(element);
  const rootFontSize = getRootFontSize();
  const width = element.getBoundingClientRect().width || element.offsetWidth || window.innerWidth;
  const gapPx = readCssLength(style, '--changelog-virtual-gap', DEFAULT_GAP_REM);
  const cardMinPx = readCssLength(style, options.cardMinProperty, options.defaultCardMinRem);
  const rowHeightPx = readCssLength(style, options.rowHeightProperty, options.defaultRowHeightRem);
  const forcedSingleColumn = options.forceSingleColumnBelowRem
    ? width <= options.forceSingleColumnBelowRem * rootFontSize
    : false;
  const measuredColumns = Math.max(1, Math.floor((width + gapPx) / (cardMinPx + gapPx)));
  const columns = forcedSingleColumn
    ? 1
    : Math.max(1, Math.min(options.maxColumns ?? measuredColumns, measuredColumns));

  return {
    columns,
    gapPx,
    rowHeightPx,
    scrollMargin: element.getBoundingClientRect().top + window.scrollY,
  };
}

function characterPathWithModal(version: VersionKey, name: string): ChangelogCharacterRoute {
  const canonicalPath = characterPath(version, name) as import('next').Route;
  const target = resolveChangelogModalRoute(canonicalPath);
  return {
    href: target.href,
    as: target.displayPath ?? canonicalPath,
  };
}

function useVirtualRows<T>(
  items: T[],
  options: RowMeasureOptions & {
    getItemKey: (row: T[], index: number) => string | number;
  },
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const hydrated = useHydrated();
  const [metrics, setMetrics] = useState<RowMetrics>(() => ({
    columns: 1,
    gapPx: DEFAULT_GAP_REM * 16,
    rowHeightPx: options.defaultRowHeightRem * 16,
    scrollMargin: 0,
  }));

  useBrowserLayoutEffect(() => {
    if (!hydrated || !containerRef.current) return undefined;
    const element = containerRef.current;

    const updateMetrics = () => {
      const next = measureRows(element, options);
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
  }, [hydrated, items.length, options]);

  const rows = useMemo(() => chunkItems(items, metrics.columns), [items, metrics.columns]);
  const hasVirtualizableItems = hydrated && items.length > VIRTUALIZATION_THRESHOLD;
  const {
    isActive: shouldVirtualize,
    virtualizer: rowVirtualizer,
  } = useAppRouterWindowVirtualizer<HTMLDivElement>({
    count: rows.length,
    estimateSize: () => metrics.rowHeightPx,
    gap: metrics.gapPx,
    getItemKey: (index) => options.getItemKey(rows[index] ?? [], index),
    overscan: 2,
    scrollMargin: metrics.scrollMargin,
    enabled: hasVirtualizableItems && rows.length > 0,
  });

  useEffect(() => {
    rowVirtualizer.measure();
  }, [
    metrics.columns,
    metrics.gapPx,
    metrics.rowHeightPx,
    rowVirtualizer,
    shouldVirtualize,
  ]);

  return {
    containerRef,
    hydrated,
    metrics,
    rows,
    rowVirtualizer,
    hasVirtualizableItems,
    shouldVirtualize,
  };
}

function renderVirtualRows<T>({
  rows,
  rowVirtualizer,
  className,
  renderItem,
}: {
  rows: T[][];
  rowVirtualizer: ReactVirtualizer<Window, HTMLDivElement>;
  className: string;
  renderItem: (item: T, index: number, rowIndex: number) => ReactNode;
}) {
  return rowVirtualizer.getVirtualItems().map((virtualRow) => {
    const row = rows[virtualRow.index] ?? [];
    const rowStyle: VirtualRowStyle = {
      '--changelog-virtual-row-start': `${virtualRow.start - rowVirtualizer.options.scrollMargin}px`,
    };

    return (
      <div
        key={virtualRow.key}
        ref={rowVirtualizer.measureElement}
        className="c-changelog__virtual-row"
        data-index={virtualRow.index}
        style={rowStyle}
      >
        <div className={className}>
          {row.map((item, index) => renderItem(item, index, virtualRow.index))}
        </div>
      </div>
    );
  });
}

function AddedCharacterCard({
  character,
  version,
}: {
  character: ChangelogAddedCharacter;
  version: VersionKey;
}) {
  const route = characterPathWithModal(version, character.name);

  return (
    <div className="c-changelog__card" key={character.name}>
      <div className="c-changelog__card-media">
        <ChangelogCharacterLink
          {...route}
          scroll={false}
          portrait={character.portrait}
          targetName={character.name}
          className="block w-full h-full"
        >
          <ThumbnailImage
            source={character.portrait}
            sizes="3.5rem"
            alt={character.name}
            className="c-changelog__card-img transition-opacity hover:opacity-85"
            fallback={(
              <TextAvatar
                alt={character.name}
                className="c-changelog__card-img transition-opacity hover:opacity-85"
              />
            )}
            loading="lazy"
          />
        </ChangelogCharacterLink>
      </div>
      <div className="c-changelog__card-body">
        <div className="c-changelog__card-name">
          <ChangelogCharacterLink
            {...route}
            scroll={false}
            portrait={character.portrait}
            targetName={character.name}
            className="hover:text-primary transition-colors"
          >
            {character.name}
          </ChangelogCharacterLink>
        </div>
        <div className="c-changelog__card-meta">
          <span className="c-changelog__card-tag">{character.gender}</span>
          <span className="c-changelog__card-tag">{character.realm}</span>
        </div>
        <div className="c-changelog__card-meta">
          <span className="c-changelog__card-tag">{character.affiliation}</span>
        </div>
      </div>
    </div>
  );
}

function VirtualizedAddedGrid({
  characters,
  version,
}: {
  characters: ChangelogAddedCharacter[];
  version: VersionKey;
}) {
  const measureOptions = useMemo<RowMeasureOptions & {
    getItemKey: (row: ChangelogAddedCharacter[], index: number) => string | number;
  }>(() => ({
    cardMinProperty: '--changelog-added-card-min',
    defaultCardMinRem: ADDED_CARD_MIN_REM,
    rowHeightProperty: '--changelog-added-row-height',
    defaultRowHeightRem: ADDED_ROW_HEIGHT_REM,
    forceSingleColumnBelowRem: 45,
    getItemKey: (row, index) => row[0]?.name ?? index,
  }), []);
  const {
    containerRef,
    hydrated,
    metrics,
    rows,
    rowVirtualizer,
    hasVirtualizableItems,
    shouldVirtualize,
  } = useVirtualRows(characters, measureOptions);
  const gridStyle: VirtualRowStyle = {
    '--changelog-virtual-columns': String(metrics.columns),
  };

  if (!shouldVirtualize) {
    const staticCharacters = hydrated && !hasVirtualizableItems
      ? characters
      : characters.slice(0, INITIAL_STATIC_CHARACTER_COUNT);

    return (
      <div ref={containerRef} className="c-changelog__grid">
        {staticCharacters.map((character) => (
          <AddedCharacterCard
            key={character.name}
            character={character}
            version={version}
          />
        ))}
      </div>
    );
  }

  return (
    <div ref={containerRef} className="c-changelog__virtual-grid c-changelog__virtual-grid--added" style={gridStyle}>
      <div className="c-changelog__virtual-spacer" style={{ height: `${rowVirtualizer.getTotalSize()}px` }}>
        {renderVirtualRows({
          rows,
          rowVirtualizer,
          className: 'c-changelog__virtual-row-grid',
          renderItem: (character) => (
            <AddedCharacterCard
              key={character.name}
              character={character}
              version={version}
            />
          ),
        })}
      </div>
    </div>
  );
}

function UpdatedCharacterCard({
  character,
  version,
  previousVersion,
  virtualized = false,
}: {
  character: ChangelogUpdatedCharacter;
  version: VersionKey;
  previousVersion?: VersionKey;
  virtualized?: boolean;
}) {
  const t = useTranslations(messages);
  const oldVersionLink = previousVersion ? characterPathWithModal(previousVersion, character.name) : undefined;
  const newVersionLink = characterPathWithModal(version, character.name);
  const oldComparisonPortrait = character.image?.oldPortrait;
  const newComparisonPortrait = character.image?.newPortrait;
  const className = virtualized
    ? 'c-changelog__update-item c-changelog__update-item--virtual'
    : 'c-changelog__update-item';

  return (
    <div className={className} key={character.name}>
      <div className="c-changelog__update-media">
        <ChangelogCharacterLink
          {...newVersionLink}
          scroll={false}
          portrait={character.portrait}
          targetName={character.name}
          className="block w-full h-full"
        >
          <ThumbnailImage
            source={character.portrait}
            sizes="3.5rem"
            alt={character.name}
            className="c-changelog__update-img transition-opacity hover:opacity-85"
            fallback={(
              <TextAvatar
                alt={character.name}
                className="c-changelog__update-img transition-opacity hover:opacity-85"
              />
            )}
            loading="lazy"
          />
        </ChangelogCharacterLink>
      </div>
      <div className="c-changelog__update-content">
        <div className="c-changelog__update-name">
          <ChangelogCharacterLink
            {...newVersionLink}
            scroll={false}
            portrait={character.portrait}
            targetName={character.name}
            className="hover:text-primary transition-colors"
          >
            {character.name}
          </ChangelogCharacterLink>
        </div>
        <div className="c-changelog__update-details">
          <div className="c-changelog__update-info">
            {character.settings.map((setting, index) => (
              <div className="c-changelog__setting-change" key={`${setting.field}-${index}`}>
                <span className="c-changelog__setting-label">
                  {setting.field}:
                </span>
                <span className="c-changelog__setting-value">
                  {setting.oldValue}
                </span>
                <span className="c-changelog__setting-arrow">➔</span>
                <span className="c-changelog__setting-value">
                  {setting.newValue}
                </span>
              </div>
            ))}

            {character.textUpdatedFields.length > 0 && (
              <div className="c-changelog__text-updated">
                <span className="c-changelog__setting-label">
                  {t('characterLoreUpdated')}{character.textUpdatedFields.some((field) => field !== 'rawText') ? ':' : ''}
                </span>
                <div className="flex flex-wrap gap-1">
                  {character.textUpdatedFields.filter((field) => field !== 'rawText').map((field) => (
                    <span className="c-changelog__text-tag" key={field}>
                      {TEXT_FIELD_LABELS[field] ? t(TEXT_FIELD_LABELS[field]) : field}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {character.image && oldComparisonPortrait && newComparisonPortrait && (
            <div className="c-changelog__img-change">
              <span className="c-changelog__img-label">{t('characterArtworkUpdated')}</span>
              <div className="c-changelog__img-comparison">
                <div className="c-changelog__compare-avatar c-changelog__compare-avatar--old hover:opacity-100 transition-all">
                  {oldVersionLink ? (
                    <ChangelogCharacterLink
                      {...oldVersionLink}
                      scroll={false}
                      portrait={oldComparisonPortrait}
                      targetName={character.name}
                      title={t('viewInVersion', { p0: previousVersion ? VERSION_LABELS[previousVersion] : '' })}
                      className="block w-full h-full"
                    >
                      <ThumbnailImage
                        source={oldComparisonPortrait}
                        sizes="2.5rem"
                        alt={t('previousArtwork')}
                        className="c-changelog__compare-img"
                        fallback={(
                          <TextAvatar alt={t('previousArtwork')} className="c-changelog__compare-img" />
                        )}
                        loading="lazy"
                      />
                    </ChangelogCharacterLink>
                  ) : (
                    <ThumbnailImage
                      source={oldComparisonPortrait}
                      sizes="2.5rem"
                      alt={t('previousArtwork')}
                      className="c-changelog__compare-img"
                      fallback={(
                        <TextAvatar alt={t('previousArtwork')} className="c-changelog__compare-img" />
                      )}
                      loading="lazy"
                    />
                  )}
                </div>
                <span className="c-changelog__img-arrow">➔</span>
                <div className="c-changelog__compare-avatar hover:border-[rgba(211,177,99,0.6)] transition-all">
                  <ChangelogCharacterLink
                    {...newVersionLink}
                    scroll={false}
                    portrait={newComparisonPortrait}
                    targetName={character.name}
                    title={t('viewInVersion', { p0: VERSION_LABELS[version] })}
                    className="block w-full h-full"
                  >
                    <ThumbnailImage
                      source={newComparisonPortrait}
                      sizes="2.5rem"
                      alt={t('newArtwork')}
                      className="c-changelog__compare-img"
                      fallback={(
                        <TextAvatar alt={t('newArtwork')} className="c-changelog__compare-img" />
                      )}
                      loading="lazy"
                    />
                  </ChangelogCharacterLink>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function VirtualizedUpdatedList({
  characters,
  version,
  previousVersion,
}: {
  characters: ChangelogUpdatedCharacter[];
  version: VersionKey;
  previousVersion?: VersionKey;
}) {
  const measureOptions = useMemo<RowMeasureOptions & {
    getItemKey: (row: ChangelogUpdatedCharacter[], index: number) => string | number;
  }>(() => ({
    cardMinProperty: '--changelog-update-card-min',
    defaultCardMinRem: UPDATED_CARD_MIN_REM,
    rowHeightProperty: '--changelog-update-row-height',
    defaultRowHeightRem: UPDATED_ROW_HEIGHT_REM,
    maxColumns: MAX_UPDATED_COLUMNS,
    getItemKey: (row, index) => row[0]?.name ?? index,
  }), []);
  const {
    containerRef,
    hydrated,
    metrics,
    rows,
    rowVirtualizer,
    hasVirtualizableItems,
    shouldVirtualize,
  } = useVirtualRows(characters, measureOptions);
  const listStyle: VirtualRowStyle = {
    '--changelog-virtual-columns': String(metrics.columns),
  };

  if (!shouldVirtualize) {
    const staticCharacters = hydrated && !hasVirtualizableItems
      ? characters
      : characters.slice(0, INITIAL_STATIC_CHARACTER_COUNT);

    return (
      <div ref={containerRef} className="c-changelog__update-list" style={listStyle}>
        {staticCharacters.map((character) => (
          <UpdatedCharacterCard
            key={character.name}
            character={character}
            version={version}
            previousVersion={previousVersion}
            virtualized
          />
        ))}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="c-changelog__update-list c-changelog__update-list--virtual"
      style={listStyle}
    >
      <div className="c-changelog__virtual-spacer" style={{ height: `${rowVirtualizer.getTotalSize()}px` }}>
        {renderVirtualRows({
          rows,
          rowVirtualizer,
          className: 'c-changelog__virtual-row-grid c-changelog__virtual-row-grid--updated',
          renderItem: (character) => (
            <UpdatedCharacterCard
              key={character.name}
              character={character}
              version={version}
              previousVersion={previousVersion}
            />
          ),
        })}
      </div>
    </div>
  );
}

function RemovedCharacterList({
  characters,
  previousVersion,
}: {
  characters: ChangelogItem['removed'];
  previousVersion?: VersionKey;
}) {
  const t = useTranslations(messages);
  return (
    <div className="c-changelog__removed-list">
      {characters.map((character) => (
        previousVersion ? (
          <ChangelogCharacterLink
            key={character.name}
            {...characterPathWithModal(previousVersion, character.name)}
            scroll={false}
            targetName={character.name}
            title={t('viewBeforeRetirement', { p0: VERSION_LABELS[previousVersion] })}
            className="c-changelog__removed-item hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-400 transition-colors"
          >
            {character.name}
          </ChangelogCharacterLink>
        ) : (
          <span className="c-changelog__removed-item" key={character.name}>
            {character.name}
          </span>
        )
      ))}
    </div>
  );
}

export function ChangelogTimeline({ items }: { items: ChangelogItem[] }) {
  const t = useTranslations(messages);
  return (
    <div className="c-changelog__timeline">
      <ChangelogModalNavigationState items={items} />
      {items.map((item) => {
        const addedCount = item.added.length;
        const removedCount = item.removed.length;
        const updatedCount = item.updated.length;
        const version = item.version;
        const previousVersion = getPreviousChangelogVersion(version);

        return (
          <div className="c-changelog__item" id={`version-${item.version}`} key={item.version}>
            <div className="c-changelog__header">
              <h2 className="c-changelog__version">{item.label} {t('version')}</h2>
              <div className="c-changelog__stats">
                {addedCount > 0 && (
                  <span className="c-changelog__badge c-changelog__badge--added">
                    {t('added')}{' '}{addedCount}
                  </span>
                )}
                {removedCount > 0 && (
                  <span className="c-changelog__badge c-changelog__badge--removed">
                    {t('retired')}{' '}{removedCount}
                  </span>
                )}
                {updatedCount > 0 && (
                  <span className="c-changelog__badge c-changelog__badge--updated">
                    {t('updated')}{' '}{updatedCount}
                  </span>
                )}
              </div>
            </div>

            {addedCount > 0 && (
              <div className="c-changelog__section">
                <h3 className="c-changelog__section-title">{t('addedCharacters')}</h3>
                <VirtualizedAddedGrid characters={item.added} version={version} />
              </div>
            )}

            {removedCount > 0 && (
              <div className="c-changelog__section">
                <h3 className="c-changelog__section-title">{t('hiddenRetiredCharacters')}</h3>
                <RemovedCharacterList
                  characters={item.removed}
                  previousVersion={previousVersion}
                />
              </div>
            )}

            {updatedCount > 0 && (
              <div className="c-changelog__section">
                <h3 className="c-changelog__section-title">{t('loreArtworkChanges')}</h3>
                <VirtualizedUpdatedList
                  characters={item.updated}
                  version={version}
                  previousVersion={previousVersion}
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
