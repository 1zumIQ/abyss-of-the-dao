'use client';

import { useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import type { Route } from 'next';
import { useTranslations } from '@daoyuan/i18n/react';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { useImageComponents } from '@daoyuan/ui/image/components';
import { IntentLink, IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';
import {
  workshopEntryPath,
  workshopPackageLoreCategoryPath,
  workshopPackageLorePath,
  workshopPackagePath,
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
  type CharacterFilterSelections,
} from '@/shared/character/character-filters';
import { CatalogResultsState } from '@/shared/shell/CatalogResultsState';

import { messages } from './messages';
import type {
  WorkshopCharacterCard,
  WorkshopLoreCategoryView,
  WorkshopLoreListEntry,
  WorkshopPackageView,
} from './projection';
import { useWorkshopSearch, type WorkshopSearch } from './use-workshop-search';
import { WorkshopCharacterFilterGroups, WorkshopCharacterFilterSheet } from './WorkshopCharacterFilters';
import { WorkshopPackagePageLink, WorkshopSourceBadge } from './WorkshopEntryParts';

const CARD_PORTRAIT_SIZES = [
  '(max-width: 24.25rem) calc(100vw - 1.25rem)',
  '(max-width: 36.625rem) calc((100vw - 2.25rem) / 2)',
  '(max-width: 50.5rem) calc((100vw - 3.25rem) / 3)',
  '11.5rem',
].join(', ');

function WorkshopListShell({ labelledBy, children }: { labelledBy: string; children: ReactNode }) {
  return (
    <main className="l-app-shell c-character-detail c-lore-page" aria-labelledby={labelledBy}>
      <div className="c-character-detail__stage">{children}</div>
    </main>
  );
}

function WorkshopListHero({
  id,
  heading,
  introduction,
  view,
  count,
}: {
  id: string;
  heading: string;
  introduction: string;
  view: WorkshopPackageView;
  count: string;
}) {
  const t = useTranslations(messages);
  return (
    <div className="c-character-detail__hero">
      <div className="c-character-detail__title-stack">
        <div className="c-character-detail__title-row">
          <h1 id={id}>{heading}</h1>
        </div>
        <p className="c-lore-page__intro">{introduction}</p>
        <p className="c-workshop-dataset__source">
          <span>{t('workshopPackage')}</span>
          <WorkshopPackagePageLink packageId={view.packageId} className="c-workshop-dataset__workshop-link" />
        </p>
      </div>
      <div className="c-character-detail__meta-badges c-character-detail__hero-badges" aria-label={t('packageProperties')}>
        <WorkshopSourceBadge />
        <Badge variant="outline">{count}</Badge>
      </div>
    </div>
  );
}

/** Links between a package's character gallery and its Lore list, shown only when the other side has entries. */
function WorkshopSiblingLink({ href, label }: { href: string; label: string }) {
  return (
    <p className="c-workshop-dataset__sibling">
      <IntentPrefetchLink href={href as Route} prefetchMode="full">{label}</IntentPrefetchLink>
    </p>
  );
}

/**
 * The list's search box, shown only when the Dataset publishes search, and
 * the list's other controls. Progress and failure are announced as builtin
 * lists announce them.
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

function WorkshopCharacterCardView({
  card,
  galleryPath,
  favorite,
  onToggleFavorite,
}: {
  card: WorkshopCharacterCard;
  galleryPath: Route;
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
            backgroundPath: galleryPath,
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
            {card.aliases.length > 0 ? (
              <span className="c-character-card__affiliation" title={card.aliases.join('、')}>
                {card.aliases.join('、')}
              </span>
            ) : null}
          </div>
          {card.summary ? <p>{card.summary}</p> : null}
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

const NO_SELECTIONS: CharacterFilterSelections = new Map();

/**
 * `/packages/<packageId>`: the package's characters, searchable when the
 * Dataset publishes search, with the builtin gallery's favorites filter and
 * its facet filters over the package's own values and extras. A Workshop
 * favorite is its `workshop:<entry ID>`.
 */
export function WorkshopPackageGallery({
  view,
  cards,
}: {
  view: WorkshopPackageView;
  cards: readonly WorkshopCharacterCard[];
}) {
  const t = useTranslations(messages);
  const { favoriteIds, toggleFavorite } = useUserPreferences();
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [selections, setSelections] = useState(NO_SELECTIONS);
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const scopeIds = useMemo(() => cards.map(({ id }) => id), [cards]);
  const filterGroups = useMemo(() => characterFilterGroups(cards), [cards]);
  const search = useWorkshopSearch({ packageId: view.packageId, scope: 'characters', scopeIds, items: cards });
  const visibleCards = useMemo(
    () => search.results.filter((card) => (
      (!favoritesOnly || favoriteIds.has(card.id)) && matchesCharacterFilters(card, filterGroups, selections)
    )),
    [favoriteIds, favoritesOnly, filterGroups, search.results, selections],
  );
  const activeFilterCount = activeCharacterFilterCount(filterGroups, selections);
  const galleryPath = workshopPackagePath(view.packageId) as Route;
  const changeSelection = (key: string, selected: ReadonlySet<string>) => {
    setSelections((previous) => new Map(previous).set(key, selected));
  };
  const resetFilters = () => {
    search.setQuery('');
    setFavoritesOnly(false);
    setSelections(NO_SELECTIONS);
  };
  const filterControls = { groups: filterGroups, selections, onSelectionChange: changeSelection };

  return (
    <WorkshopListShell labelledBy="workshop-package-title">
      <WorkshopListHero
        id="workshop-package-title"
        heading={view.title}
        introduction={t('packageIntroduction')}
        view={view}
        count={t('characterCount', { count: view.characterCount })}
      />
      {view.loreCount > 0 ? (
        <WorkshopSiblingLink href={workshopPackageLorePath(view.packageId)} label={t('browseLore')} />
      ) : null}
      <LorePageSeparator />
      {cards.length > 0 ? (
        <>
          <WorkshopSearchToolbar search={search} label={t('searchCharacters')} placeholder={t('searchCharactersPlaceholder')}>
            <FavoritesOnlyButton
              id="workshop-favorites-only"
              favoritesOnly={favoritesOnly}
              onFavoritesOnlyChange={setFavoritesOnly}
              label={t('favoritesOnly')}
            />
            {filterGroups.length > 0 ? (
              <WorkshopCharacterFilterSheet
                {...filterControls}
                open={filterSheetOpen}
                onOpenChange={setFilterSheetOpen}
                activeCount={activeFilterCount}
                resultCount={visibleCards.length}
                totalCount={cards.length}
                canReset={activeFilterCount > 0 || favoritesOnly || search.query !== ''}
                onReset={resetFilters}
              />
            ) : null}
          </WorkshopSearchToolbar>
          {filterGroups.length > 0 ? <WorkshopCharacterFilterGroups {...filterControls} /> : null}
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
              aria-label={t('characterList', { p0: view.title })}
            >
              <div className="l-character-grid">
                {visibleCards.map((card) => (
                  <WorkshopCharacterCardView
                    key={card.id}
                    card={card}
                    galleryPath={galleryPath}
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
          titleId="workshop-package-empty-title"
          title={t('noCharacters')}
          description={t('packageIntroduction')}
        />
      )}
    </WorkshopListShell>
  );
}

type WorkshopLoreResultEntry = WorkshopLoreListEntry & Readonly<{ category?: string }>;

/** Lore entry cards; search results mark the query and name a category the page does not. */
function WorkshopLoreEntryList({
  entries,
  label,
  query = '',
}: {
  entries: readonly WorkshopLoreResultEntry[];
  label: string;
  query?: string;
}) {
  return (
    <div className="c-lore-entry-list" aria-label={label}>
      {entries.map((entry) => (
        <article className="c-lore-entry-card" key={entry.id}>
          <div className="c-lore-entry-card__header">
            <a href={workshopEntryPath('lore', entry.id)} className="c-lore-entry-card__title">
              <SearchHighlightedText text={entry.title} query={query} />
            </a>
            {entry.category === undefined ? null : <span className="c-lore-entry-card__id">{entry.category}</span>}
          </div>
          {entry.aliases.length > 0 ? (
            <div className="c-lore-entry-card__keys">
              {entry.aliases.map((alias) => <span key={alias}><SearchHighlightedText text={alias} query={query} /></span>)}
            </div>
          ) : null}
        </article>
      ))}
    </div>
  );
}

/**
 * The answer to a Lore search once its index has loaded: the ranked entries,
 * or the builtin Lore list's empty and failure states. While the index loads
 * the page keeps its unsearched list.
 */
function WorkshopLoreSearchResults({ search }: { search: WorkshopSearch<WorkshopLoreResultEntry> }) {
  const t = useTranslations(messages);
  if (search.state.status === 'error') return <WorkshopSearchFailure state={search.state} onRetry={search.retry} />;
  return search.results.length > 0 ? (
    <WorkshopLoreEntryList entries={search.results} label={t('searchResults')} query={search.deferredQuery} />
  ) : (
    <CatalogResultsState
      className="c-empty-state"
      role="status"
      titleId="workshop-lore-search-empty-title"
      title={t('noMatchingLore')}
      description={t('tryAnotherKeyword')}
    />
  );
}

function showsSearchResults(search: WorkshopSearch<unknown>): boolean {
  return search.searching && search.state.status !== 'loading';
}

/** `/packages/<packageId>/lore`: the package's Lore categories and their entries, searchable when the Dataset publishes search. */
export function WorkshopLoreIndex({
  view,
  categories,
}: {
  view: WorkshopPackageView;
  categories: readonly WorkshopLoreCategoryView[];
}) {
  const t = useTranslations(messages);
  const entries = useMemo(
    () => categories.flatMap(({ category, entries }) => entries.map((entry) => ({ ...entry, category }))),
    [categories],
  );
  const scopeIds = useMemo(() => entries.map(({ id }) => id), [entries]);
  const search = useWorkshopSearch({ packageId: view.packageId, scope: 'lore', scopeIds, items: entries });
  return (
    <WorkshopListShell labelledBy="workshop-lore-title">
      <WorkshopListHero
        id="workshop-lore-title"
        heading={view.title}
        introduction={t('loreIntroduction')}
        view={view}
        count={t('entryCount', { count: view.loreCount })}
      />
      {view.characterCount > 0 ? (
        <WorkshopSiblingLink href={workshopPackagePath(view.packageId)} label={t('browseCharacters')} />
      ) : null}
      <LorePageSeparator />
      {categories.length > 0 ? (
        <>
          <WorkshopSearchToolbar search={search} label={t('searchLore')} placeholder={t('searchLorePlaceholder')} />
          {showsSearchResults(search) ? <WorkshopLoreSearchResults search={search} /> : (
            <div className="c-lore-category-grid" aria-label={t('loreCategories')}>
              {categories.map(({ category, entries: categoryEntries }) => (
                <article className="c-lore-category-card" key={category}>
                  <IntentPrefetchLink
                    href={workshopPackageLoreCategoryPath(view.packageId, category) as Route}
                    prefetchMode="full"
                    className="c-lore-category-card__title"
                  >
                    {category}
                  </IntentPrefetchLink>
                  <p>{t('entryCount', { count: categoryEntries.length })}</p>
                  <div className="c-lore-category-card__samples" aria-label={t('categoryEntries', { p0: category })}>
                    {categoryEntries.map((entry) => (
                      <a key={entry.id} href={workshopEntryPath('lore', entry.id)}>{entry.title}</a>
                    ))}
                  </div>
                </article>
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
          description={t('loreIntroduction')}
        />
      )}
    </WorkshopListShell>
  );
}

/**
 * `/packages/<packageId>/lore/<category>`: one category's entries, titled
 * from the manifest. Its search reads the package's whole Lore index, whose
 * entries `loreIds` lists, and shows the hits of this category.
 */
export function WorkshopLoreCategoryPage({
  view,
  category,
  loreIds,
}: {
  view: WorkshopPackageView;
  category: WorkshopLoreCategoryView;
  loreIds: readonly string[];
}) {
  const t = useTranslations(messages);
  const search = useWorkshopSearch({ packageId: view.packageId, scope: 'lore', scopeIds: loreIds, items: category.entries });
  return (
    <WorkshopListShell labelledBy="workshop-lore-category-title">
      <WorkshopListHero
        id="workshop-lore-category-title"
        heading={category.category}
        introduction={t('categoryIntroduction')}
        view={view}
        count={t('entryCount', { count: category.entries.length })}
      />
      <LorePageSeparator />
      <WorkshopSearchToolbar search={search} label={t('searchLore')} placeholder={t('searchLorePlaceholder')} />
      {showsSearchResults(search) ? <WorkshopLoreSearchResults search={search} /> : (
        <WorkshopLoreEntryList entries={category.entries} label={t('categoryEntries', { p0: category.category })} />
      )}
    </WorkshopListShell>
  );
}
