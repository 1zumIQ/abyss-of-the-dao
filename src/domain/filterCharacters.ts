import { characterAffiliations, realmSortWeight, type Affiliation, type CharacterRecord, type Gender, type RealmTier, type World } from './character';
import { buildSearchText, matchesSearchText, normalizeSearchQuery } from './searchText';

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

  text = buildSearchText([
    character.name,
    ...character.aliases,
    character.affiliation,
    ...characterAffiliations(character),
    character.realm,
    character.realmTier,
    character.rawText,
  ]);

  searchCache.set(character, text);
  return text;
}

function getSearchMatchPriority(character: CharacterRecord, query: string): number {
  if (!query) return 0;

  const nameLower = character.name.toLocaleLowerCase('zh-CN');
  if (nameLower === query) return 1;
  if (nameLower.includes(query)) return 2;

  const importantInfo = [
    ...character.aliases,
    character.affiliation,
    ...characterAffiliations(character),
    character.realm,
    character.realmTier
  ].filter(Boolean).join('\n').toLocaleLowerCase('zh-CN');

  if (importantInfo.includes(query)) return 3;

  return 4;
}

export function filterCharacters(characters: CharacterRecord[], filters: CharacterFilters): CharacterRecord[] {
  const query = normalizeSearchQuery(filters.query);

  return characters
    .filter((character) => {
      if (!matchesSearchText(searchableText(character), query)) return false;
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
      if (query) {
        const priorityA = getSearchMatchPriority(a, query);
        const priorityB = getSearchMatchPriority(b, query);
        if (priorityA !== priorityB) {
          return priorityA - priorityB;
        }
      }

      const realmDelta = realmSortWeight(a.realmTier) - realmSortWeight(b.realmTier);
      if (realmDelta !== 0) return realmDelta;
      return a.name.localeCompare(b.name, 'zh-CN');
    });
}
