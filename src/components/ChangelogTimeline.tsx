'use client';

/* eslint-disable @next/next/no-img-element -- Portraits use direct R2 CDN URLs and need standard loading. */
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { useWindowVirtualizer, type ReactVirtualizer } from '@tanstack/react-virtual';
import { ChangelogCharacterLink } from './ChangelogCharacterLink';
import { useModalInteraction } from './ModalInteractionProvider';
import type { ModalCharacterSequenceEntry } from './modalCharacterSequence';
import {
  PUBLISHED_VERSION_KEYS,
  VERSION_LABELS,
  type VersionKey,
} from '@/modules/catalog/versioning';
import { characterPath } from '@/modules/catalog/character/routes';
import type { CharacterImageSize } from '@/modules/catalog/character/domain';

export interface ChangelogItem {
  version: string;
  label: string;
  added: Array<{
    name: string;
    gender: string;
    realm: string;
    realmTier: string;
    affiliation: string;
    imageThumb: string;
    imageThumbSize?: CharacterImageSize;
  }>;
  removed: Array<{
    name: string;
  }>;
  updated: Array<{
    name: string;
    image?: {
      oldThumb: string;
      oldThumbSize?: CharacterImageSize;
      newThumb: string;
      newThumbSize?: CharacterImageSize;
    };
    settings: Array<{
      field: string;
      oldValue: string;
      newValue: string;
    }>;
    textUpdatedFields: string[];
    gender: string;
    realm: string;
    realmTier: string;
    affiliation: string;
    imageThumb: string;
    imageThumbSize?: CharacterImageSize;
  }>;
}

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

const TEXT_FIELD_LABELS: Record<string, string> = {
  description: '基本描述',
  identity: '身份设定',
  position: '所处位置',
  appearance: '容貌外表',
  personality: '性格特点',
  ability: '功法能力',
  deeds: '生平事迹',
};

const INITIAL_STATIC_CHARACTER_COUNT = 12;
const VIRTUALIZATION_THRESHOLD = 12;
const DEFAULT_GAP_REM = 1;
const ADDED_CARD_MIN_REM = 13.75;
const ADDED_ROW_HEIGHT_REM = 6;
const UPDATED_CARD_MIN_REM = 24;
const UPDATED_ROW_HEIGHT_REM = 10.5;
const MAX_UPDATED_COLUMNS = 2;
const METRIC_DELTA = 0.5;
const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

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

function getPreviousVersionKey(version: string): VersionKey | undefined {
  const currentIndex = PUBLISHED_VERSION_KEYS.indexOf(version as VersionKey);
  if (currentIndex > 0) {
    return PUBLISHED_VERSION_KEYS[currentIndex - 1];
  }
  return undefined;
}

function addChangelogCharacterSequenceEntry(
  entries: ModalCharacterSequenceEntry[],
  seen: Set<string>,
  version: VersionKey | undefined,
  character: { name: string } | undefined,
) {
  if (!version || !character) return;
  const name = character.name.trim();
  if (!name) return;

  const key = `${version}\0${name}`;
  if (seen.has(key)) return;

  seen.add(key);
  entries.push({ version, name });
}

function buildChangelogCharacterSequenceEntries(items: ChangelogItem[]): ModalCharacterSequenceEntry[] {
  const entries: ModalCharacterSequenceEntry[] = [];
  const seen = new Set<string>();

  for (const item of items) {
    const version = PUBLISHED_VERSION_KEYS.includes(item.version as VersionKey)
      ? item.version as VersionKey
      : undefined;
    const previousVersion = version ? getPreviousVersionKey(version) : undefined;

    for (const character of item.added) {
      addChangelogCharacterSequenceEntry(entries, seen, version, character);
    }

    for (const character of item.removed) {
      addChangelogCharacterSequenceEntry(entries, seen, previousVersion, character);
    }

    for (const character of item.updated) {
      addChangelogCharacterSequenceEntry(entries, seen, version, character);
    }
  }

  return entries;
}

function ChangelogModalNavigationState({ items }: { items: ChangelogItem[] }) {
  const { patchModalInteractionState } = useModalInteraction();
  const characterSequenceEntries = useMemo(() => buildChangelogCharacterSequenceEntries(items), [items]);

  useEffect(() => {
    patchModalInteractionState({
      variant: 'changelog',
      backgroundSearch: undefined,
      closeToPath: '/changelog',
      closeStrategy: 'history-first',
      characterSequenceEntries,
      characterSequenceVersion: undefined,
      shareLanding: undefined,
    });
  }, [characterSequenceEntries, patchModalInteractionState]);

  return null;
}

function characterPathWithModal(version: VersionKey, name: string): ChangelogCharacterRoute {
  const canonicalPath = characterPath(version, name) as import('next').Route;
  return {
    href: `/changelog/(..)${version}/characters/${encodeURIComponent(name)}` as import('next').Route,
    as: canonicalPath,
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
  const shouldVirtualize = hydrated && items.length > VIRTUALIZATION_THRESHOLD;
  const rowVirtualizer = useWindowVirtualizer<HTMLDivElement>({
    count: rows.length,
    estimateSize: () => metrics.rowHeightPx,
    gap: metrics.gapPx,
    getItemKey: (index) => options.getItemKey(rows[index] ?? [], index),
    overscan: 2,
    scrollMargin: metrics.scrollMargin,
    enabled: shouldVirtualize && rows.length > 0,
  });

  useEffect(() => {
    rowVirtualizer.measure();
  }, [metrics.columns, metrics.gapPx, metrics.rowHeightPx, rowVirtualizer]);

  return {
    containerRef,
    hydrated,
    metrics,
    rows,
    rowVirtualizer,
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
        {character.imageThumb ? (
          <ChangelogCharacterLink
            {...route}
            scroll={false}
            imageThumb={character.imageThumb}
            imageThumbSize={character.imageThumbSize}
            label={`正在打开 ${character.name} 详情`}
            className="block w-full h-full"
          >
            <img
              src={character.imageThumb}
              alt={character.name}
              className="c-changelog__card-img transition-opacity hover:opacity-85"
              loading="lazy"
            />
          </ChangelogCharacterLink>
        ) : (
          <div className="w-full h-full bg-neutral-900" />
        )}
      </div>
      <div className="c-changelog__card-body">
        <div className="c-changelog__card-name">
          <ChangelogCharacterLink
            {...route}
            scroll={false}
            imageThumb={character.imageThumb}
            imageThumbSize={character.imageThumbSize}
            label={`正在打开 ${character.name} 详情`}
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
    shouldVirtualize,
  } = useVirtualRows(characters, measureOptions);
  const gridStyle: VirtualRowStyle = {
    '--changelog-virtual-columns': String(metrics.columns),
  };

  if (!shouldVirtualize) {
    const staticCharacters = hydrated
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
  const oldVersionLink = previousVersion ? characterPathWithModal(previousVersion, character.name) : undefined;
  const newVersionLink = characterPathWithModal(version, character.name);
  const oldComparisonImage = character.image?.oldThumb;
  const newComparisonImage = character.image?.newThumb;
  const className = virtualized
    ? 'c-changelog__update-item c-changelog__update-item--virtual'
    : 'c-changelog__update-item';

  return (
    <div className={className} key={character.name}>
      <div className="c-changelog__update-media">
        {character.imageThumb ? (
          <ChangelogCharacterLink
            {...newVersionLink}
            scroll={false}
            imageThumb={character.imageThumb}
            imageThumbSize={character.imageThumbSize}
            label={`正在打开 ${character.name} 详情`}
            className="block w-full h-full"
          >
            <img
              src={character.imageThumb}
              alt={character.name}
              className="c-changelog__update-img transition-opacity hover:opacity-85"
              loading="lazy"
            />
          </ChangelogCharacterLink>
        ) : (
          <div className="w-full h-full bg-neutral-900" />
        )}
      </div>
      <div className="c-changelog__update-content">
        <div className="c-changelog__update-name">
          <ChangelogCharacterLink
            {...newVersionLink}
            scroll={false}
            imageThumb={character.imageThumb}
            imageThumbSize={character.imageThumbSize}
            label={`正在打开 ${character.name} 详情`}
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
                  人物设定更新:
                </span>
                <div className="flex flex-wrap gap-1">
                  {character.textUpdatedFields.map((field) => (
                    <span className="c-changelog__text-tag" key={field}>
                      {TEXT_FIELD_LABELS[field] || field}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {character.image && oldComparisonImage && newComparisonImage && (
            <div className="c-changelog__img-change">
              <span className="c-changelog__img-label">人物原画更新:</span>
              <div className="c-changelog__img-comparison">
                <div className="c-changelog__compare-avatar c-changelog__compare-avatar--old hover:opacity-100 transition-all">
                  {oldVersionLink ? (
                    <ChangelogCharacterLink
                      {...oldVersionLink}
                      scroll={false}
                      imageThumb={oldComparisonImage}
                      imageThumbSize={character.image?.oldThumbSize}
                      label={`正在打开 ${character.name} 详情`}
                      title={`在 ${previousVersion ? VERSION_LABELS[previousVersion] : ''} 版本中查看`}
                      className="block w-full h-full"
                    >
                      <img
                        src={oldComparisonImage}
                        alt="旧版原画"
                        className="c-changelog__compare-img"
                        loading="lazy"
                      />
                    </ChangelogCharacterLink>
                  ) : (
                    <img
                      src={oldComparisonImage}
                      alt="旧版原画"
                      className="c-changelog__compare-img"
                      loading="lazy"
                    />
                  )}
                </div>
                <span className="c-changelog__img-arrow">➔</span>
                <div className="c-changelog__compare-avatar hover:border-[rgba(211,177,99,0.6)] transition-all">
                  <ChangelogCharacterLink
                    {...newVersionLink}
                    scroll={false}
                    imageThumb={newComparisonImage}
                    imageThumbSize={character.image?.newThumbSize ?? character.imageThumbSize}
                    label={`正在打开 ${character.name} 详情`}
                    title={`在 ${VERSION_LABELS[version]} 版本中查看`}
                    className="block w-full h-full"
                  >
                    <img
                      src={newComparisonImage}
                      alt="新版原画"
                      className="c-changelog__compare-img"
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
    forceSingleColumnBelowRem: 55,
    maxColumns: MAX_UPDATED_COLUMNS,
    getItemKey: (row, index) => row[0]?.name ?? index,
  }), []);
  const {
    containerRef,
    hydrated,
    metrics,
    rows,
    rowVirtualizer,
    shouldVirtualize,
  } = useVirtualRows(characters, measureOptions);
  const listStyle: VirtualRowStyle = {
    '--changelog-virtual-columns': String(metrics.columns),
  };

  if (!shouldVirtualize) {
    const staticCharacters = hydrated
      ? characters
      : characters.slice(0, INITIAL_STATIC_CHARACTER_COUNT);

    return (
      <div ref={containerRef} className="c-changelog__update-list">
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
  return (
    <div className="c-changelog__removed-list">
      {characters.map((character) => (
        previousVersion ? (
          <ChangelogCharacterLink
            key={character.name}
            {...characterPathWithModal(previousVersion, character.name)}
            scroll={false}
            label={`正在打开 ${character.name} 详情`}
            title={`在下线前的 ${VERSION_LABELS[previousVersion]} 版本中查看详情`}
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
  return (
    <div className="c-changelog__timeline">
      <ChangelogModalNavigationState items={items} />
      {items.map((item) => {
        const addedCount = item.added.length;
        const removedCount = item.removed.length;
        const updatedCount = item.updated.length;
        const version = item.version as VersionKey;
        const previousVersion = getPreviousVersionKey(item.version);

        return (
          <div className="c-changelog__item" id={`version-${item.version}`} key={item.version}>
            <div className="c-changelog__header">
              <h2 className="c-changelog__version">{item.label} 版本</h2>
              <div className="c-changelog__stats">
                {addedCount > 0 && (
                  <span className="c-changelog__badge c-changelog__badge--added">
                    新增 {addedCount}
                  </span>
                )}
                {removedCount > 0 && (
                  <span className="c-changelog__badge c-changelog__badge--removed">
                    下线 {removedCount}
                  </span>
                )}
                {updatedCount > 0 && (
                  <span className="c-changelog__badge c-changelog__badge--updated">
                    更新 {updatedCount}
                  </span>
                )}
              </div>
            </div>

            {addedCount > 0 && (
              <div className="c-changelog__section">
                <h3 className="c-changelog__section-title">新增人物</h3>
                <VirtualizedAddedGrid characters={item.added} version={version} />
              </div>
            )}

            {removedCount > 0 && (
              <div className="c-changelog__section">
                <h3 className="c-changelog__section-title">隐藏/下线人物</h3>
                <RemovedCharacterList
                  characters={item.removed}
                  previousVersion={previousVersion}
                />
              </div>
            )}

            {updatedCount > 0 && (
              <div className="c-changelog__section">
                <h3 className="c-changelog__section-title">设定与图片更迭</h3>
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
