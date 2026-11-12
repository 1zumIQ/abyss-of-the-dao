'use client';

import { WIKI_CHARACTER_FACET_UNKNOWN } from '@daoyuan/content/wiki-dataset/character-facets';
import { InfoGrid } from '@/shared/character/InfoGrid';
import type { WorkshopEntryView } from '@/shared/workshop/workshop-entry';

import type { CharacterEntry } from './character-entry';

/**
 * The character's facts grid: a builtin record's facts, or a Workshop
 * character's in the same grid.
 */
export function CharacterEntryFacts({ entry }: { entry: CharacterEntry }) {
  return entry.kind === 'builtin'
    ? <InfoGrid character={entry.character} />
    : <WorkshopCharacterFacts workshop={entry.workshop} />;
}

/**
 * The builtin grid over the character's facets: aliases on the first line,
 * then world, faction, realm and gender, an absent facet unknown as a builtin
 * record spells it. The grid holds nothing a builtin character's does not:
 * the summary is the card's and the page hero's line, the provenance is
 * behind the entry's info action, and keywords and extras are not listed, since a package may write
 * any number of them.
 */
function WorkshopCharacterFacts({ workshop }: { workshop: WorkshopEntryView<'character'> }) {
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
    />
  );
}
