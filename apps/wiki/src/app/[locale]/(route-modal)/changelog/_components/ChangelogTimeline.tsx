'use client';
import { messages } from "./messages";
import { useTranslations } from '@daoyuan/i18n/react';

import {
  useEffect,
  useMemo,
  useRef,
  type CSSProperties,
  type ReactNode,
} from 'react';
import type { VirtualItem } from '@tanstack/react-virtual';
import { useAppRouterWindowVirtualizer } from '@daoyuan/ui/window-virtualizer';
import { ChangelogCharacterLink } from '@/app/[locale]/(route-modal)/changelog/_components/ChangelogCharacterLink';
import { resolveRootSlotModalRoute } from '@/features/modal/navigation/source-resolvers';
import { ChangelogModalNavigationState } from '@/app/[locale]/(route-modal)/changelog/_components/ChangelogModalNavigationState';
import { useHydrated } from '@/shared/shell/useHydrated';
import { chunkRows, useGridMetrics, type GridMeasureOptions } from '@/shared/shell/grid-metrics';
import {
  VERSION_LABELS,
  type VersionKey,
} from '@daoyuan/content/versioning';
import { characterPath } from '@daoyuan/content/character/routes';
import { TextAvatar } from '@/shared/character/TextAvatar';
import { useImageComponents } from '@daoyuan/ui/image/components';
import { getPreviousChangelogVersion, type ChangelogItem } from '../_lib/changelog-item';

export type { ChangelogItem } from "../_lib/changelog-item";

type ChangelogAddedCharacter = ChangelogItem['added'][number];
type ChangelogUpdatedCharacter = ChangelogItem['updated'][number];
type ChangelogCharacterRoute = {
  href: import('next').Route;
  as: import('next').Route;
};

type VirtualRowStyle = CSSProperties & {
  '--changelog-virtual-columns'?: string;
  '--changelog-virtual-row-start'?: string;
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
const rowGap = { gapProperty: '--changelog-virtual-gap', defaultGapRem: 1 };
const addedRows: GridMeasureOptions = {
  ...rowGap,
  cardMinProperty: '--changelog-added-card-min',
  defaultCardMinRem: 13.75,
  rowHeightProperty: '--changelog-added-row-height',
  defaultRowHeightRem: 6,
  forceSingleColumnBelowRem: 45,
};
const updatedRows: GridMeasureOptions = {
  ...rowGap,
  cardMinProperty: '--changelog-update-card-min',
  defaultCardMinRem: 20,
  rowHeightProperty: '--changelog-update-row-height',
  defaultRowHeightRem: 10.5,
  maxColumns: 2,
};

function characterPathWithModal(version: VersionKey, name: string): ChangelogCharacterRoute {
  const canonicalPath = characterPath(version, name) as import('next').Route;
  const target = resolveRootSlotModalRoute(canonicalPath);
  return {
    href: target.href,
    as: target.displayPath ?? canonicalPath,
  };
}

function useVirtualRows<T extends { name: string }>(items: T[], options: GridMeasureOptions) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const hydrated = useHydrated();
  const metrics = useGridMetrics(containerRef, items.length, options, hydrated);

  const rows = useMemo(() => chunkRows(items, metrics.columns), [items, metrics.columns]);
  const hasVirtualizableItems = hydrated && items.length > VIRTUALIZATION_THRESHOLD;
  const {
    isActive: shouldVirtualize,
    virtualItems: virtualRows,
    totalSize,
    virtualizer: rowVirtualizer,
  } = useAppRouterWindowVirtualizer<HTMLDivElement>({
    count: rows.length,
    estimateSize: () => metrics.rowHeightPx,
    gap: metrics.gapPx,
    getItemKey: (index) => rows[index]?.[0]?.name ?? index,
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
    virtualRows,
    totalSize,
    measureElement: rowVirtualizer.measureElement,
    hasVirtualizableItems,
    shouldVirtualize,
  };
}

function renderVirtualRows<T>({
  rows,
  virtualRows,
  scrollMargin,
  measureElement,
  className,
  renderItem,
}: {
  rows: T[][];
  virtualRows: readonly VirtualItem[];
  scrollMargin: number;
  measureElement: (element: HTMLDivElement | null) => void;
  className: string;
  renderItem: (item: T, index: number, rowIndex: number) => ReactNode;
}) {
  return virtualRows.map((virtualRow) => {
    const row = rows[virtualRow.index] ?? [];
    const rowStyle: VirtualRowStyle = {
      '--changelog-virtual-row-start': `${virtualRow.start - scrollMargin}px`,
    };

    return (
      <div
        key={virtualRow.key}
        ref={measureElement}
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
  const { ThumbnailImage } = useImageComponents();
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
  const {
    containerRef,
    hydrated,
    metrics,
    rows,
    virtualRows,
    totalSize,
    measureElement,
    hasVirtualizableItems,
    shouldVirtualize,
  } = useVirtualRows(characters, addedRows);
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
      <div className="c-changelog__virtual-spacer" style={{ height: `${totalSize}px` }}>
        {renderVirtualRows({
          rows,
          virtualRows,
          scrollMargin: metrics.scrollMargin,
          measureElement,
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
  const { ThumbnailImage } = useImageComponents();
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
  const {
    containerRef,
    hydrated,
    metrics,
    rows,
    virtualRows,
    totalSize,
    measureElement,
    hasVirtualizableItems,
    shouldVirtualize,
  } = useVirtualRows(characters, updatedRows);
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
      <div className="c-changelog__virtual-spacer" style={{ height: `${totalSize}px` }}>
        {renderVirtualRows({
          rows,
          virtualRows,
          scrollMargin: metrics.scrollMargin,
          measureElement,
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
