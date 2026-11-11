import { characterAffiliations, type Affiliation, type Gender, type RealmTier, type World } from '@daoyuan/content/character/domain';
import { builtinWikiEntryId, type WikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import type { GalleryCharacter } from '@/features/gallery/gallery';

export interface CharacterFilters {
  genders: Set<Gender>;
  worlds: Set<World>;
  realms: Set<RealmTier>;
  affiliations: Set<Affiliation>;
  favoritesOnly: boolean;
  favoriteIds: ReadonlySet<WikiEntryId>;
}

export function filterCharacters(
  characters: readonly GalleryCharacter[],
  filters: CharacterFilters,
): GalleryCharacter[] {
  return characters.filter((character) => {
    if (!filters.genders.has(character.gender)) return false;
    if (!filters.worlds.has(character.world)) return false;
    if (!filters.realms.has(character.realmTier)) return false;
    if (!characterAffiliations(character).some((affiliation) => filters.affiliations.has(affiliation as Affiliation))) {
      return false;
    }
    if (filters.favoritesOnly && !filters.favoriteIds.has(builtinWikiEntryId(character.id))) return false;
    return true;
  });
}
