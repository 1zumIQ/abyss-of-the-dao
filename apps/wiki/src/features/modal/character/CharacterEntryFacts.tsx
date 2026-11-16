'use client';

import type { Route } from 'next';
import { useCallback, useMemo } from 'react';
import { WIKI_CHARACTER_FACET_UNKNOWN } from '@daoyuan/content/wiki-dataset/character-facets';
import { InfoGrid, type InfoGridFilterHrefs, type InfoGridFilterInPlace } from '@/shared/character/InfoGrid';
import {
  useOptionalModalInteractionActions,
  useOptionalModalInteractionSelector,
  type ModalInteractionState,
} from '@/features/modal/navigation/ModalInteractionProvider';
import type { WorkshopEntryView } from '@/shared/workshop/workshop-entry';

import type { CharacterEntry } from './character-entry';
import { characterFacetFilterHrefs } from './character-facet-filters';

const selectGalleryBehind = (state: ModalInteractionState | null) => (
  state?.variant === 'gallery' && !state.shareLanding ? state.galleryPath : undefined
);

/**
 * Filters the gallery open behind a gallery modal in place: the gallery takes
 * the fact's filter as its background search, and closing the modal returns to
 * it filtered. A fact that leads to another gallery, or a modal over anything
 * else, is not filtered in place.
 */
function useFilterGalleryInPlace(): InfoGridFilterInPlace | undefined {
  const galleryPath = useOptionalModalInteractionSelector(selectGalleryBehind);
  const actions = useOptionalModalInteractionActions();
  const filterInPlace = useCallback((href: string) => {
    const target = new URL(href, 'https://wiki.invalid');
    if (!actions || target.pathname !== galleryPath) return false;
    actions.patchModalInteractionState({ backgroundSearch: target.search, closeToPath: href as Route });
    return true;
  }, [actions, galleryPath]);
  return galleryPath && actions ? filterInPlace : undefined;
}

/**
 * The character's facts grid: a builtin record's facts, or a Workshop
 * character's in the same grid. Each known fact filters the entry's gallery:
 * in place under a gallery modal, else by opening it filtered; an embed opens
 * it in a new tab.
 */
export function CharacterEntryFacts({
  entry,
  openLinksInNewTab,
}: {
  entry: CharacterEntry;
  openLinksInNewTab?: boolean;
}) {
  const filterHrefs = useMemo(() => characterFacetFilterHrefs(entry), [entry]);
  const filterInPlace = useFilterGalleryInPlace();
  return entry.kind === 'builtin'
    ? <InfoGrid character={entry.character} filterHrefs={filterHrefs} filterInPlace={filterInPlace} openLinksInNewTab={openLinksInNewTab} />
    : <WorkshopCharacterFacts workshop={entry.workshop} filterHrefs={filterHrefs} filterInPlace={filterInPlace} openLinksInNewTab={openLinksInNewTab} />;
}

/**
 * The builtin grid over the character's facets: aliases on the first line,
 * then world, faction, realm and gender, an absent facet unknown as a builtin
 * record spells it. The grid holds nothing a builtin character's does not:
 * the summary is the card's and the page hero's line, the provenance is
 * behind the entry's info action, and keywords and extras are not listed, since a package may write
 * any number of them.
 */
function WorkshopCharacterFacts({
  workshop,
  filterHrefs,
  filterInPlace,
  openLinksInNewTab,
}: {
  workshop: WorkshopEntryView<'character'>;
  filterHrefs: InfoGridFilterHrefs;
  filterInPlace?: InfoGridFilterInPlace;
  openLinksInNewTab?: boolean;
}) {
  const { aliases, facets } = workshop.document;
  return (
    <InfoGrid
      character={{
        aliases,
        world: facets.world ?? WIKI_CHARACTER_FACET_UNKNOWN,
        affiliation: facets.affiliation ?? '',
        realm: facets.realm,
        realmTier: facets.realmTier ?? WIKI_CHARACTER_FACET_UNKNOWN,
        gender: facets.gender ?? WIKI_CHARACTER_FACET_UNKNOWN,
      }}
      filterHrefs={filterHrefs}
      filterInPlace={filterInPlace}
      openLinksInNewTab={openLinksInNewTab}
    />
  );
}
