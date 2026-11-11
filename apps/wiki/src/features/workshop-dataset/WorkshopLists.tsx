'use client';

import { useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import type { Route } from 'next';
import { RotateCcw } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { useImageComponents } from '@daoyuan/ui/image/components';
import { IntentLink, IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';
import {
  workshopEntryPath,
  workshopListPath,
  type WorkshopEntryRouteKind,
} from '@daoyuan/content/wiki-dataset/routes';
import { FavoritesOnlyButton } from '@/features/gallery/components/GalleryQuickToggles';
import { GalleryResultsState } from '@/features/gallery/components/StateViews';
import { LorePageSeparator } from '@/features/lore/LorePageSeparator';
import { useRouteModalCoordinator } from '@/features/modal/navigation/RouteModalCoordinator';
import { resolveRootSlotModalRoute } from '@/features/modal/navigation/source-resolvers';
import { FavoriteButton } from '@/features/preferences/FavoriteButton';
import { useUserPreferences } from '@/features/preferences/UserPreferencesProvider';
import { TextAvatar } from '@/shared/character/TextAvatar';
import { decodedImageHandoffFrom } from '@/shared/character/portrait';
import { CatalogSearchField, CatalogSearchProgressStatus } from '@/shared/search/CatalogSearchControls';
import { SearchHighlightedText } from '@/shared/search/SearchHighlight';
import { getCatalogSearchProgress, type CatalogSearchState } from '@/shared/search/use-catalog-search';
import {
  activeCharacterFilterCount,
  characterFilterGroups,
  matchesCharacterFilters,
} from '@/shared/character/character-filters';
import { CatalogResultsState } from '@/shared/shell/CatalogResultsState';

import { messages } from './messages';
import type {
  WorkshopCharacterCard,
  WorkshopCharacterList,
  WorkshopLoreList,
  WorkshopLoreListEntry,
  WorkshopPackageView,
} from './projection';
import { useWorkshopSearch, type WorkshopSearch } from './use-workshop-search';
import {
  matchesWorkshopFilter,
  useCharacterFilterGroups,
  usePackageFilterGroup,
  useWorkshopListSelections,
  WorkshopFilterGroups,
  WorkshopFilterSheet,
  type WorkshopFilterGroup,
} from './WorkshopListFilters';
import { WorkshopSourceBadge } from './WorkshopEntryParts';

const CARD_PORTRAIT_SIZES = [
  '(max-width: 24.25rem) calc(100vw - 1.25rem)',
  '(max-width: 36.625rem) calc((100vw - 2.25rem) / 2)',
  '(max-width: 50.5rem) calc((100vw - 3.25rem) / 3)',
  '11.5rem',
].join(', ');

const CATEGORY_GROUP_KEY = 'category';

function WorkshopListShell({ labelledBy, children }: { labelledBy: string; children: ReactNode }) {
  return (
    <main className="l-app-shell c-character-detail c-lore-page" aria-labelledby={labelledBy}>
      <div className="c-character-detail__stage">{children}</div>
    </main>
  );
}

/**
 * The list's heading, its Workshop source and its size, then the link over to
 * the other kind's list.
 */
function WorkshopListHero({
  id,
  heading,
  introduction,
  count,
  sibling,
}: {
  id: string;
  heading: string;
  introduction: string;
  count: string;
  sibling: Readonly<{ kind: WorkshopEntryRouteKind; label: string }>;
}) {
  const t = useTranslations(messages);
  return (
    <>
      <div className="c-character-detail__hero">
        <div className="c-character-detail__title-stack">
          <div className="c-character-detail__title-row">
            <h1 id={id}>{heading}</h1>
          </div>
          <p className="c-lore-page__intro">{introduction}</p>
        </div>
        <div className="c-character-detail__meta-badges c-character-detail__hero-badges" aria-label={t('listProperties')}>
          <WorkshopSourceBadge />
          <Badge variant="outline">{count}</Badge>
        </div>
      </div>
      <p className="c-workshop-dataset__sibling">
        <IntentPrefetchLink href={workshopListPath(sibling.kind) as Route} prefetchMode="full">
          {sibling.label}
        </IntentPrefetchLink>
      </p>
      <LorePageSeparator />
    </>
  );
}

/**
 * The list's search box, shown only when the catalog publishes Workshop
 * search, and the list's other controls. Progress and failure are announced
 * as builtin lists announce them.
 */
function WorkshopSearchToolbar({
  search,
  label,
  placeholder,
  children,
}: {
  search: WorkshopSearch<unknown>;
  label: string;
  placeholder: string;
  children?: ReactNode;
}) {
  const t = useTranslations(messages);
  if (!search.searchable && !children) return null;
  const progress = getCatalogSearchProgress(search.state);
  const status = progress === 'initial-loading'
    ? t('loadingSearch')
    : progress === 'updating'
      ? t('updatingSearchResults')
      : search.state.status === 'error'
        ? t('searchUnavailable')
        : undefined;
  return (
    <div className="c-workshop-dataset__search" role={search.searchable ? 'search' : undefined}>
      {search.searchable ? (
        <CatalogSearchField
          label={label}
          value={search.query}
          onValueChange={search.setQuery}
          onSearchIntent={search.preload}
          placeholder={placeholder}
          className="c-workshop-dataset__search-field"
        />
      ) : null}
      {children}
      <CatalogSearchProgressStatus label={status} />
    </div>
  );
}

/** A failed search, with the builtin Lore list's retry or refresh action. */
function WorkshopSearchFailure({ state, onRetry }: { state: Extract<CatalogSearchState, { status: 'error' }>; onRetry(): void }) {
  const t = useTranslations(messages);
  return (
    <CatalogResultsState
      className="c-empty-state"
      role="alert"
      ariaLive="polite"
      titleId="workshop-search-error-title"
      title={t('searchUnavailable')}
      description={state.recoverable ? t('retrySearch') : t('searchPageMismatch')}
      action={(
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={state.recoverable ? onRetry : () => window.location.reload()}
        >
          {state.recoverable ? t('reload') : t('refreshPage')}
        </Button>
      )}
    />
  );
}

/** The package titles of a list, by package ID. */
function usePackageTitles(packages: readonly WorkshopPackageView[]): ReadonlyMap<string, string> {
  return useMemo(() => new Map(packages.map(({ packageId, title }) => [packageId, title])), [packages]);
}

function WorkshopCharacterCardView({
  card,
  packageTitle,
  favorite,
  onToggleFavorite,
}: {
  card: WorkshopCharacterCard;
  packageTitle: string | undefined;
  favorite: boolean;
  onToggleFavorite: (id: string) => void;
}) {
  const { ThumbnailImage } = useImageComponents();
  const t = useTranslations(messages);
  const { openRouteModal, prefetchRouteModal } = useRouteModalCoordinator();
  const targetRoute = resolveRootSlotModalRoute(workshopEntryPath('character', card.id));
  const displayHref = targetRoute.displayPath ?? targetRoute.href;
  const portrait = card.portrait ?? undefined;

  return (
    <article className="c-character-card">
      <IntentLink
        href={displayHref}
        prefetch={false}
        onIntent={() => prefetchRouteModal(targetRoute)}
        className="c-character-card__open-btn"
        aria-label={t('viewCharacterDetails', { p0: card.title })}
        onClick={(event: MouseEvent<HTMLAnchorElement>) => {
          if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          const handoff = decodedImageHandoffFrom(portrait?.url, event.currentTarget.querySelector('img'));
          openRouteModal({
            source: 'gallery',
            targetRoute,
            backgroundPath: workshopListPath('character') as Route,
            context: {
              variant: 'gallery',
              backgroundSearch: undefined,
              closeToPath: undefined,
              closeStrategy: undefined,
              characterSequenceVersion: undefined,
              characterSequenceEntries: [],
              shareLanding: undefined,
              resolveRoute: resolveRootSlotModalRoute,
            },
            openingImage: portrait ? { portrait, handoff } : undefined,
            targetName: card.title,
          });
        }}
      >
        <ThumbnailImage
          key={portrait?.url ?? `missing:${card.id}`}
          source={portrait}
          sizes={CARD_PORTRAIT_SIZES}
          coverAspectRatio={2 / 3}
          alt={card.title}
          fallback={<TextAvatar alt={card.title} text={card.title.slice(0, 2)} />}
          loading="lazy"
          decoding="async"
        />
        <div className="c-character-card__body">
          <div className="c-character-card__heading">
            <div className="c-character-card__title-line">
              <h2>{card.title}</h2>
            </div>
            {packageTitle === undefined ? null : (
              <span className="c-character-card__affiliation" title={packageTitle}>{packageTitle}</span>
            )}
          </div>
        </div>
      </IntentLink>
      <FavoriteButton
        characterName={card.title}
        favoriteId={card.id}
        favorite={favorite}
        onToggleFavorite={onToggleFavorite}
        size="compact"
        appearance="bookmark"
        className="c-character-card__favorite"
      />
    </article>
  );
}

/**
 * `/characters/workshop`: every public Workshop character, searchable when
 * the catalog publishes Workshop search, with the builtin gallery's favorites
 * filter, a package filter and the facet filters. A package's own extras are
 * filters only while that one package is shown. A Workshop favorite is its
 * `workshop:<entry ID>`.
 */
export function WorkshopCharacterGallery({ list }: { list: WorkshopCharacterList }) {
  const t = useTranslations(messages);
  const { packages, characters } = list;
  const { favoriteIds, toggleFavorite } = useUserPreferences();
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const { selections, select, reset } = useWorkshopListSelections(packages);
  const packageTitles = usePackageTitles(packages);
  const packageGroup = usePackageFilterGroup(packages);
  const shownPackages = packageGroup === null
    ? packages.map(({ packageId }) => packageId)
    : packageGroup.options.filter((packageId) => matchesWorkshopFilter(packageGroup, selections, packageId));
  const onePackage = shownPackages.length === 1 ? shownPackages[0] : undefined;
  const characterGroups = useMemo(
    () => characterFilterGroups(characters, characters.filter(({ packageId }) => packageId === onePackage)),
    [characters, onePackage],
  );
  const labelledGroups = useCharacterFilterGroups(characterGroups);
  const filterGroups = packageGroup === null ? labelledGroups : [packageGroup, ...labelledGroups];
  const extraGroupKeys = characterGroups.filter(({ source }) => source.kind === 'extra').map(({ key }) => key);
  const search = useWorkshopSearch({ scope: 'characters', items: characters });
  const visibleCards = search.results.filter((card) => (
    (!favoritesOnly || favoriteIds.has(card.id))
    && matchesWorkshopFilter(packageGroup, selections, card.packageId)
    && matchesCharacterFilters(card, characterGroups, selections)
  ));
  const activeFilterCount = activeCharacterFilterCount(filterGroups, selections);
  const resetFilters = () => {
    search.setQuery('');
    setFavoritesOnly(false);
    reset();
  };
  const filterControls = {
    groups: filterGroups,
    selections,
    onSelectionChange: (key: string, selected: ReadonlySet<string>) => select(key, selected, extraGroupKeys),
  };

  return (
    <WorkshopListShell labelledBy="workshop-characters-title">
      <WorkshopListHero
        id="workshop-characters-title"
        heading={t('workshopCharacters')}
        introduction={t('charactersIntroduction')}
        count={t('characterCount', { count: characters.length })}
        sibling={{ kind: 'lore', label: t('browseLore') }}
      />
      {characters.length > 0 ? (
        <>
          <WorkshopSearchToolbar search={search} label={t('searchCharacters')} placeholder={t('searchCharactersPlaceholder')}>
            <FavoritesOnlyButton
              id="workshop-favorites-only"
              favoritesOnly={favoritesOnly}
              onFavoritesOnlyChange={setFavoritesOnly}
              label={t('favoritesOnly')}
            />
            {filterGroups.length > 0 ? (
              <WorkshopFilterSheet
                {...filterControls}
                activeCount={activeFilterCount}
                resultCount={visibleCards.length}
                totalCount={characters.length}
                canReset={activeFilterCount > 0 || favoritesOnly || search.query !== ''}
                onReset={resetFilters}
              />
            ) : null}
          </WorkshopSearchToolbar>
          {filterGroups.length > 0 ? <WorkshopFilterGroups {...filterControls} /> : null}
          {search.state.status === 'error' ? (
            <GalleryResultsState
              state="error"
              recoverable={search.state.recoverable}
              onRetry={search.retry}
              onReload={() => window.location.reload()}
            />
          ) : visibleCards.length === 0 ? (
            <GalleryResultsState state="empty" onResetFilters={resetFilters} />
          ) : (
            <section
              className="c-character-virtual-grid c-character-virtual-grid--static"
              aria-label={t('workshopCharacters')}
            >
              <div className="l-character-grid">
                {visibleCards.map((card) => (
                  <WorkshopCharacterCardView
                    key={card.id}
                    card={card}
                    packageTitle={packageTitles.get(card.packageId)}
                    favorite={favoriteIds.has(card.id)}
                    onToggleFavorite={toggleFavorite}
                  />
                ))}
              </div>
            </section>
          )}
        </>
      ) : (
        <CatalogResultsState
          className="c-empty-state"
          role="status"
          titleId="workshop-characters-empty-title"
          title={t('noCharacters')}
          description={t('emptyListDescription')}
        />
      )}
    </WorkshopListShell>
  );
}

/**
 * Lore entry cards, each with its package; search results mark the query and
 * name the category, which a category section heads instead.
 */
function WorkshopLoreEntryList({
  entries,
  packageTitles,
  label,
  query,
}: {
  entries: readonly WorkshopLoreListEntry[];
  packageTitles: ReadonlyMap<string, string>;
  label: string;
  /** The query of search results; left out in a category section. */
  query?: string;
}) {
  return (
    <div className="c-lore-entry-list" aria-label={label}>
      {entries.map((entry) => (
        <article className="c-lore-entry-card" key={entry.id}>
          <div className="c-lore-entry-card__header">
            <a href={workshopEntryPath('lore', entry.id)} className="c-lore-entry-card__title">
              <SearchHighlightedText text={entry.title} query={query ?? ''} />
            </a>
            {query === undefined ? null : <span className="c-lore-entry-card__id">{entry.category}</span>}
          </div>
          <p>{packageTitles.get(entry.packageId)}</p>
        </article>
      ))}
    </div>
  );
}

/** Entries by category, in the order of each category's first entry. */
function byCategory(entries: readonly WorkshopLoreListEntry[]) {
  const categories = new Map<string, WorkshopLoreListEntry[]>();
  for (const entry of entries) {
    const category = categories.get(entry.category);
    if (category) category.push(entry);
    else categories.set(entry.category, [entry]);
  }
  return [...categories].map(([category, members]) => ({ category, entries: members }));
}

/**
 * `/lore/workshop`: every public Workshop Lore entry by category, with a
 * package and a category filter, searchable when the catalog publishes
 * Workshop search. A search lists its hits ranked, each naming its category.
 * While the index loads the page keeps its unsearched list.
 */
export function WorkshopLoreList({ list }: { list: WorkshopLoreList }) {
  const t = useTranslations(messages);
  const { packages, lore } = list;
  const { selections, select, reset } = useWorkshopListSelections(packages);
  const packageTitles = usePackageTitles(packages);
  const packageGroup = usePackageFilterGroup(packages);
  const categories = useMemo(() => byCategory(lore).map(({ category }) => category), [lore]);
  const categoryGroup: WorkshopFilterGroup | null = categories.length < 2
    ? null
    : { key: CATEGORY_GROUP_KEY, title: t('category'), options: categories };
  const filterGroups = [packageGroup, categoryGroup].filter((group) => group !== null);
  const search = useWorkshopSearch({ scope: 'lore', items: lore });
  const searched = search.searching && search.state.status !== 'loading';
  const visibleEntries = (searched ? search.results : lore).filter((entry) => (
    matchesWorkshopFilter(packageGroup, selections, entry.packageId)
    && matchesWorkshopFilter(categoryGroup, selections, entry.category)
  ));
  const activeFilterCount = activeCharacterFilterCount(filterGroups, selections);
  const resetFilters = () => {
    search.setQuery('');
    reset();
  };
  const filterControls = { groups: filterGroups, selections, onSelectionChange: select };

  return (
    <WorkshopListShell labelledBy="workshop-lore-title">
      <WorkshopListHero
        id="workshop-lore-title"
        heading={t('workshopLore')}
        introduction={t('loreIntroduction')}
        count={t('entryCount', { count: lore.length })}
        sibling={{ kind: 'character', label: t('browseCharacters') }}
      />
      {lore.length > 0 ? (
        <>
          <WorkshopSearchToolbar search={search} label={t('searchLore')} placeholder={t('searchLorePlaceholder')}>
            {filterGroups.length > 0 ? (
              <WorkshopFilterSheet
                {...filterControls}
                title={t('loreFilters')}
                resultStatusLabel={t('visibleEntryCount', { p0: visibleEntries.length, p1: lore.length })}
                activeCount={activeFilterCount}
                resultCount={visibleEntries.length}
                totalCount={lore.length}
                canReset={activeFilterCount > 0 || search.query !== ''}
                onReset={resetFilters}
              />
            ) : null}
          </WorkshopSearchToolbar>
          {filterGroups.length > 0 ? <WorkshopFilterGroups {...filterControls} /> : null}
          {searched && search.state.status === 'error' ? (
            <WorkshopSearchFailure state={search.state} onRetry={search.retry} />
          ) : visibleEntries.length === 0 ? (
            <CatalogResultsState
              className="c-empty-state"
              role="status"
              titleId="workshop-lore-search-empty-title"
              title={t('noMatchingLore')}
              description={t('adjustSearchFilters')}
              action={(
                <Button type="button" variant="outline" onClick={resetFilters}>
                  <RotateCcw data-icon="inline-start" />
                  {t('clearFilters')}
                </Button>
              )}
            />
          ) : searched ? (
            <WorkshopLoreEntryList
              entries={visibleEntries}
              packageTitles={packageTitles}
              label={t('searchResults')}
              query={search.deferredQuery}
            />
          ) : (
            <div className="c-workshop-dataset__categories" aria-label={t('loreCategories')}>
              {byCategory(visibleEntries).map(({ category, entries }) => (
                <section key={category} className="c-workshop-dataset__category" aria-label={category}>
                  <h2 className="c-workshop-dataset__category-title">
                    {category}
                    <span>{t('entryCount', { count: entries.length })}</span>
                  </h2>
                  <WorkshopLoreEntryList
                    entries={entries}
                    packageTitles={packageTitles}
                    label={t('categoryEntries', { p0: category })}
                  />
                </section>
              ))}
            </div>
          )}
        </>
      ) : (
        <CatalogResultsState
          className="c-empty-state"
          role="status"
          titleId="workshop-lore-empty-title"
          title={t('noLore')}
          description={t('emptyListDescription')}
        />
      )}
    </WorkshopListShell>
  );
}
