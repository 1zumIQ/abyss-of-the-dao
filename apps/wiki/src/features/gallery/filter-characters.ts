import { AFFILIATIONS, characterAffiliations, type Affiliation, type Gender, type RealmTier, type World } from '@daoyuan/content/character/domain';
import type { WikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import type { GalleryCharacter } from '@/features/gallery/gallery';

export interface CharacterFilters {
  genders: Set<Gender>;
  worlds: Set<World>;
  realms: Set<RealmTier>;
  affiliations: Set<Affiliation>;
  /** The packages a Workshop character must come from; null when the gallery filters no package. */
  packageIds: ReadonlySet<string> | null;
  favoritesOnly: boolean;
  favoriteIds: ReadonlySet<WikiEntryId>;
}

const LISTED_AFFILIATIONS: ReadonlySet<string> = new Set(AFFILIATIONS);

/**
 * A character passes the affiliation filter through one of its factions. One
 * that names no faction the filter lists has nothing to select, so it passes
 * exactly while every listed faction is selected, as an unknown gender or
 * world passes while the whole group is.
 */
function matchesAffiliations(
  character: GalleryCharacter,
  selected: ReadonlySet<string>,
  everyListedSelected: boolean,
): boolean {
  const affiliations = characterAffiliations(character);
  if (affiliations.some((affiliation) => selected.has(affiliation))) return true;
  return everyListedSelected && !affiliations.some((affiliation) => LISTED_AFFILIATIONS.has(affiliation));
}

export function filterCharacters(
  characters: readonly GalleryCharacter[],
  filters: CharacterFilters,
): GalleryCharacter[] {
  const everyListedAffiliationSelected = AFFILIATIONS.every((affiliation) => filters.affiliations.has(affiliation));
  return characters.filter((character) => {
    if (!filters.genders.has(character.gender)) return false;
    if (!filters.worlds.has(character.world)) return false;
    if (!filters.realms.has(character.realmTier)) return false;
    if (!matchesAffiliations(character, filters.affiliations, everyListedAffiliationSelected)) return false;
    if (filters.packageIds && 'packageId' in character && !filters.packageIds.has(character.packageId)) return false;
    if (filters.favoritesOnly && !filters.favoriteIds.has(character.entryId)) return false;
    return true;
  });
}
