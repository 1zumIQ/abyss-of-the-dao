import { characterAffiliations, realmSortWeight, type Affiliation, type CharacterRecord, type Gender, type RealmTier, type World } from './character';

export interface CharacterFilters {
  query: string;
  genders: Set<Gender>;
  worlds: Set<World>;
  realms: Set<RealmTier>;
  affiliations: Set<Affiliation>;
  favoritesOnly: boolean;
  favoriteNames: Set<string>;
}

const searchCache = new WeakMap<CharacterRecord, string>();

function searchableText(character: CharacterRecord): string {
  let text = searchCache.get(character);
  if (text !== undefined) return text;

  text = [
    character.name,
    ...character.aliases,
    character.affiliation,
    ...characterAffiliations(character),
    character.realm,
    character.realmTier,
    character.rawText,
  ]
    .filter(Boolean)
    .join('\n')
    .toLocaleLowerCase('zh-CN');

  searchCache.set(character, text);
  return text;
}

export function filterCharacters(characters: CharacterRecord[], filters: CharacterFilters): CharacterRecord[] {
  const query = filters.query.trim().toLocaleLowerCase('zh-CN');

  return characters
    .filter((character) => {
      if (query && !searchableText(character).includes(query)) return false;
      if (!filters.genders.has(character.gender)) return false;
      if (!filters.worlds.has(character.world)) return false;
      if (!filters.realms.has(character.realmTier)) return false;
      if (!characterAffiliations(character).some((affiliation) => filters.affiliations.has(affiliation as Affiliation))) {
        return false;
      }
      if (filters.favoritesOnly && !filters.favoriteNames.has(character.name)) return false;
      return true;
    })
    .sort((a, b) => {
      const realmDelta = realmSortWeight(a.realmTier) - realmSortWeight(b.realmTier);
      if (realmDelta !== 0) return realmDelta;
      return a.name.localeCompare(b.name, 'zh-CN');
    });
}
