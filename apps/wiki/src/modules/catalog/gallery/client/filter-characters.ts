import { characterAffiliations, type Affiliation, type Gender, type RealmTier, type World } from '@daoyuan/catalog/character/domain';
import type { GalleryCharacter } from '@/modules/catalog/gallery/contracts';
import { characterSearchText } from './character-search';
import { matchesSearchText, normalizeSearchQuery } from '@daoyuan/catalog/search';

export interface CharacterFilters {
  query: string;
  genders: Set<Gender>;
  worlds: Set<World>;
  realms: Set<RealmTier>;
  affiliations: Set<Affiliation>;
  favoritesOnly: boolean;
  favoriteNames: Set<string>;
}

export function filterCharacters(characters: readonly GalleryCharacter[], filters: CharacterFilters): GalleryCharacter[] {
  const query = normalizeSearchQuery(filters.query);

  return characters.filter((character) => {
    if (!matchesSearchText(characterSearchText(character), query)) return false;
    if (!filters.genders.has(character.gender)) return false;
    if (!filters.worlds.has(character.world)) return false;
    if (!filters.realms.has(character.realmTier)) return false;
    if (!characterAffiliations(character).some((affiliation) => filters.affiliations.has(affiliation as Affiliation))) {
      return false;
    }
    if (filters.favoritesOnly && !filters.favoriteNames.has(character.name)) return false;
    return true;
  });
}
