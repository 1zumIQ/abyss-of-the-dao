'use client';
import { messages } from "./messages";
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
import { defaultRangeExtractor, type Range } from '@tanstack/react-virtual';
import { useAppRouterWindowVirtualizer } from '@daoyuan/ui/window-virtualizer';
import { ChangelogCharacterLink } from '@/app/[locale]/(route-modal)/changelog/_components/ChangelogCharacterLink';
import { resolveRootSlotModalRoute } from '@/features/modal/navigation/source-resolvers';
import { ChangelogModalNavigationState } from '@/app/[locale]/(route-modal)/changelog/_components/ChangelogModalNavigationState';
import { useHydrated } from '@/shared/shell/useHydrated';
import { resolveGridGeometry } from '@daoyuan/ui/grid-geometry';
import { chunkRows, getRootFontSize, GRID_METRIC_DELTA } from '@/shared/shell/grid-metrics';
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

const TEXT_FIELD_LABELS: Record<string, keyof typeof messages.en> = {
  description: 'description',
  identity: 'identity',
  position: 'location',
  appearance: 'appearance',
  personality: 'personality',
  ability: 'abilities',
  deeds: 'biography',
};

const STATIC_CHARACTER_LIMIT = 12;
const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

type TimelineRow = {
  item: ChangelogItem;
  key: string;
  gap: number;
} & (
  | { kind: 'header' }
  | { kind: 'section'; title: 'addedCharacters' | 'hiddenRetiredCharacters' | 'loreArtworkChanges' }
  | { kind: 'added'; first: number; characters: ChangelogAddedCharacter[] }
  | { kind: 'updated'; first: number; characters: ChangelogUpdatedCharacter[] }
  | { kind: 'removed' }
);

function buildRows(items: ChangelogItem[], addedColumns: number, updatedColumns: number) {
  const rows: TimelineRow[] = [];
  const headings: number[] = [];
  for (const item of items) {
    const { version, added, removed, updated } = item;
    headings.push(rows.length);
    rows.push({ item, key: version, kind: 'header', gap: 1.5 });
    const section = (title: Extract<TimelineRow, { kind: 'section' }>['title']) => {
      headings.push(rows.length);
      rows.push({ item, key: version + title, kind: 'section', title, gap: 1 });
    };
    if (added.length) {
      section('addedCharacters');
      for (const [index, characters] of chunkRows(added, addedColumns).entries()) {
        rows.push({ item, kind: 'added', first: index * addedColumns, characters, key: version + '-added-' + characters[0].name, gap: 1 });
      }
      rows[rows.length - 1].gap = 2;
    }
    if (removed.length) {
      section('hiddenRetiredCharacters');
      rows.push({ item, key: version + '-removed', kind: 'removed', gap: 2 });
    }
    if (updated.length) {
      section('loreArtworkChanges');
      for (const [index, characters] of chunkRows(updated, updatedColumns).entries()) {
        rows.push({ item, kind: 'updated', first: index * updatedColumns, characters, key: version + '-updated-' + characters[0].name, gap: 1 });
      }
    }
    rows[rows.length - 1].gap = 4;
  }

  // Keep native fragment targets and the document outline even for distant versions.
  const rangeExtractor = (range: Range) =>
    [...new Set([...headings, ...defaultRangeExtractor(range)])].sort((a, b) => a - b);
  return { rows, rangeExtractor };
}

function characterPathWithModal(version: VersionKey, name: string): ChangelogCharacterRoute {
  const canonicalPath = characterPath(version, name) as import('next').Route;
  const target = resolveRootSlotModalRoute(canonicalPath);
  return {
    href: target.href,
    as: target.displayPath ?? canonicalPath,
  };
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

function UpdatedCharacterCard({
  character,
  version,
  previousVersion,
}: {
  character: ChangelogUpdatedCharacter;
  version: VersionKey;
  previousVersion?: VersionKey;
}) {
  const { ThumbnailImage } = useImageComponents();
  const t = useTranslations(messages);
  const oldVersionLink = previousVersion ? characterPathWithModal(previousVersion, character.name) : undefined;
  const newVersionLink = characterPathWithModal(version, character.name);
  const oldComparisonPortrait = character.image?.oldPortrait;
  const newComparisonPortrait = character.image?.newPortrait;

  return (
    <div className="c-changelog__update-item" key={character.name}>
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

function TimelineContent({ row }: { row: TimelineRow }) {
  const t = useTranslations(messages);
  const { item } = row;
  const previousVersion = getPreviousChangelogVersion(item.version);
  switch (row.kind) {
    case 'header': {
      const addedCount = item.added.length;
      const removedCount = item.removed.length;
      const updatedCount = item.updated.length;
      return (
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
      );
    }
    case 'section':
      return <h3 className="c-changelog__section-title">{t(row.title)}</h3>;
    case 'removed':
      return <RemovedCharacterList characters={item.removed} previousVersion={previousVersion} />;
    case 'added':
      return (
        <div className="c-changelog__virtual-row-grid">
          {row.characters.map((character) => (
            <AddedCharacterCard key={character.name} character={character} version={item.version} />
          ))}
        </div>
      );
    case 'updated':
      return (
        <div className="c-changelog__virtual-row-grid">
          {row.characters.map((character) => (
            <UpdatedCharacterCard
              key={character.name}
              character={character}
              version={item.version}
              previousVersion={previousVersion}
            />
          ))}
        </div>
      );
  }
}

const estimatedRem = { header: 3, section: 1.75, added: 6, updated: 10.5, removed: 3 };

export function ChangelogTimeline({ items }: { items: ChangelogItem[] }) {
  const resizeAnchor = useRef<TimelineRow | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const hydrated = useHydrated();
  const [layout, setLayout] = useState({ width: 0, rem: 16, scrollMargin: 0, scrollPaddingStart: 0 });
  const { width, rem, scrollMargin, scrollPaddingStart } = layout;
  const columns = (min: number) => resolveGridGeometry({ width, gapPx: rem, cardMinPx: min * rem }).columns;
  const addedColumns = width <= 45 * rem ? 1 : columns(13.75);
  const updatedColumns = Math.min(2, columns(20));
  const { rows, rangeExtractor } = useMemo(
    () => buildRows(items, addedColumns, updatedColumns),
    [items, addedColumns, updatedColumns],
  );
  const { virtualizer, virtualItems, totalSize, isActive } = useAppRouterWindowVirtualizer<HTMLDivElement>({
    count: rows.length,
    enabled: hydrated && width > 0 && rows.length > STATIC_CHARACTER_LIMIT,
    getItemKey: (index) => rows[index].key,
    estimateSize: (index) => (estimatedRem[rows[index].kind] + rows[index].gap) * rem,
    rangeExtractor,
    overscan: 4,
    scrollMargin,
    scrollPaddingStart,
  });

  useBrowserLayoutEffect(() => {
    const element = container.current;
    if (!element) return;
    const update = () => {
      const rect = element.getBoundingClientRect();
      if (!rect.width) return;
      const next = {
        width: rect.width,
        rem: getRootFontSize(),
        scrollMargin: rect.top + window.scrollY,
        scrollPaddingStart: parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0,
      };
      if (isActive && (rect.width !== width || next.rem !== rem) && rect.top < 0) {
        // Read the first unclipped row before regrouping. During a fast scroll,
        // estimates can still be catching up with the visible DOM.
        const visible = Array.from(element.querySelectorAll<HTMLElement>('[data-index]')).find((node) => {
          const { top } = node.getBoundingClientRect();
          return top >= scrollPaddingStart && top < window.innerHeight;
        });
        const index = visible ? Number(visible.dataset.index)
          : virtualizer.getVirtualItemForOffset(window.scrollY + scrollPaddingStart)?.index;
        if (index !== undefined) resizeAnchor.current = rows[index];
      }
      setLayout((current) => current.width === next.width && current.rem === next.rem
        && Math.abs(current.scrollMargin - next.scrollMargin) < GRID_METRIC_DELTA
        && current.scrollPaddingStart === next.scrollPaddingStart ? current : next);
    };
    update();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(element);
    observer?.observe(document.body);
    window.addEventListener('resize', update);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [isActive, width, rem, rows, virtualizer, scrollPaddingStart]);

  useBrowserLayoutEffect(() => {
    if (!isActive) return;
    // Regrouping invalidates cached heights, even for rows with the same first
    // character. Unchanged headings won't trigger another ResizeObserver entry.
    virtualizer.measure();
    container.current?.querySelectorAll<HTMLDivElement>('[data-index]').forEach((element) => {
      virtualizer.resizeItem(Number(element.dataset.index), element.offsetHeight);
    });
    const anchor = resizeAnchor.current;
    resizeAnchor.current = null;
    if (!anchor) return;
    const index = rows.findIndex((row) => {
      if (row.item !== anchor.item || row.kind !== anchor.kind) return false;
      if ('first' in row && 'first' in anchor) {
        return row.first <= anchor.first && anchor.first < row.first + row.characters.length;
      }
      return row.key === anchor.key;
    });
    if (index >= 0) virtualizer.scrollToIndex(index, { align: 'start' });
  }, [virtualizer, isActive, width, rem, rows]);

  const initialJump = useRef(false);
  useEffect(() => {
    if (!isActive) return;
    const jump = () => {
      const index = rows.findIndex((row) => row.kind === 'header' && location.hash === '#version-' + row.item.version);
      if (index >= 0) virtualizer.scrollToIndex(index, { align: 'start' });
    };
    if (!initialJump.current) jump();
    initialJump.current = true;
    window.addEventListener('hashchange', jump);
    return () => window.removeEventListener('hashchange', jump);
  }, [isActive, rows, virtualizer]);

  // Only skipped rows need spacers. Adjacent rows flow together while their
  // real heights are being measured, including across version boundaries.
  const groups = new Map<ChangelogItem, { offset: number; children: ReactNode[] }>();
  const visible = isActive ? virtualItems : rows.map((_, index) => ({ index, start: 0, end: 0 }));
  let previousEnd = scrollMargin;
  for (const { index, start, end } of visible) {
    const row = rows[index];
    const offset = Math.max(0, start - previousEnd);
    if (row.kind === 'header') groups.set(row.item, { offset, children: [] });
    if (!isActive && (!width || rows.length > STATIC_CHARACTER_LIMIT)
      && 'first' in row && row.first >= STATIC_CHARACTER_LIMIT) continue;
    const style: CSSProperties & { '--changelog-virtual-columns': number } = {
      '--changelog-virtual-columns': row.kind === 'added' ? addedColumns : updatedColumns,
      marginTop: row.kind === 'header' ? 0 : offset,
      paddingBottom: row.gap + 'rem',
    };
    groups.get(row.item)?.children.push(
      <div key={row.key} ref={isActive ? virtualizer.measureElement : undefined}
        className={isActive ? "c-changelog__virtual-row" : "c-changelog__static-row"} data-index={index} style={style}>
        <TimelineContent row={row} />
      </div>,
    );
    previousEnd = end;
  }

  return (
    <div className="c-changelog__timeline">
      <ChangelogModalNavigationState items={items} />
      <div ref={container} style={{ paddingBottom: isActive ? Math.max(0, totalSize + scrollMargin - previousEnd) : 0 }}>
        {Array.from(groups, ([item, { offset, children }]) => (
          <div className="c-changelog__item" id={'version-' + item.version} key={item.version} style={{ marginTop: offset }}>
            {children}
          </div>
        ))}
      </div>
    </div>
  );
}
