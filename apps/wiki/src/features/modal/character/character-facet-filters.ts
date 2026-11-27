import { AFFILIATIONS, characterAffiliations } from '@daoyuan/content/character/domain';
import { REALM_TIERS, WORLDS } from '@daoyuan/content/character/domain/contracts';
import { versionPath } from '@daoyuan/content/versioning';
import { WIKI_CHARACTER_FACET_UNKNOWN } from '@daoyuan/content/wiki-dataset/character-facets';
import { workshopListPath } from '@daoyuan/content/wiki-dataset/routes';
import { commaSeparatedStrings, commaSeparatedWorlds } from '@/shared/character/facet-filter-values';
import type { InfoGridFacet, InfoGridFilterHrefs } from '@/shared/character/InfoGrid';

import type { CharacterEntry } from './character-entry';

/** A facet's values the gallery filters by, its unknown value never one of them. */
type FacetValues = Readonly<Record<InfoGridFacet, readonly string[]>>;

const known = (value: string | undefined, domain?: readonly string[]): string[] => (
  value && value !== WIKI_CHARACTER_FACET_UNKNOWN && (!domain || domain.includes(value)) ? [value] : []
);

/**
 * The gallery filtered to one facet's values, in the gallery's own search
 * parameters: the facet's name, its values joined by commas.
 */
function filterHref(galleryPath: string, facet: InfoGridFacet, values: readonly string[]): string {
  const list = facet === 'world' ? commaSeparatedWorlds : commaSeparatedStrings;
  const search = new URLSearchParams({ [facet]: list.serialize([...values]) });
  return `${galleryPath}?${search}`;
}

/**
 * Where each of a character's facts leads: its gallery, filtered to the
 * characters that share it. A builtin character's gallery is its version's
 * and filters by the game's values; a Workshop character's is the Workshop
 * gallery, whose worlds and factions are open. An unknown fact leads nowhere.
 */
export function characterFacetFilterHrefs(entry: CharacterEntry): InfoGridFilterHrefs {
  let galleryPath: string;
  let values: FacetValues;
  if (entry.kind === 'builtin') {
    const { character } = entry;
    galleryPath = versionPath(entry.version);
    values = {
      world: known(character.world, WORLDS),
      realm: known(character.realmTier, REALM_TIERS),
      affiliation: characterAffiliations(character).filter((value) => (AFFILIATIONS as readonly string[]).includes(value)),
    };
  } else {
    const { facets } = entry.workshop.document;
    galleryPath = workshopListPath('character');
    values = {
      world: known(facets.world),
      realm: known(facets.realmTier, REALM_TIERS),
      affiliation: characterAffiliations({ affiliation: facets.affiliation ?? '' })
        .filter((value) => value !== WIKI_CHARACTER_FACET_UNKNOWN),
    };
  }
  return Object.fromEntries(
    (Object.entries(values) as [InfoGridFacet, readonly string[]][])
      .filter(([, facetValues]) => facetValues.length > 0)
      .map(([facet, facetValues]) => [facet, filterHref(galleryPath, facet, facetValues)]),
  );
}
