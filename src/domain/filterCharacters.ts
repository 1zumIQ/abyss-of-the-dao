import { characterAffiliations, realmSortWeight, type Affiliation, type CharacterRecord, type Gender, type RealmTier, type World } from './character';
import { buildSearchText, matchesSearchText, normalizeSearchQuery, searchMatchPriority } from './searchText';

export interface CharacterFilters {
  query: string;
  genders: Set<Gender>;
  worlds: Set<World>;
  realms: Set<RealmTier>;
  affiliations: Set<Affiliation>;
  favoritesOnly: boolean;
  favoriteNames: Set<string>;
}

export type CharacterSortMode = 'default' | 'weekly';

export type CharacterSortOptions = {
  mode: CharacterSortMode;
  query: string;
  weeklyCounts?: ReadonlyMap<number, number>;
};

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
  return searchMatchPriority(query, {
    primaryText: character.name,
    importantParts: [
      ...character.aliases,
      character.affiliation,
      ...characterAffiliations(character),
      character.realm,
      character.realmTier,
    ],
    fullText: searchableText(character),
  });
}

export function filterCharacters(characters: CharacterRecord[], filters: CharacterFilters): CharacterRecord[] {
  const query = normalizeSearchQuery(filters.query);

  return characters.filter((character) => {
    if (!matchesSearchText(searchableText(character), query)) return false;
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

export function sortCharacters(
  characters: readonly CharacterRecord[],
  options: CharacterSortOptions,
): CharacterRecord[] {
  const query = normalizeSearchQuery(options.query);
  const weeklyCounts = options.mode === 'weekly'
    && options.weeklyCounts
    && characters.every((character) => {
      const count = options.weeklyCounts?.get(character.id);
      return Number.isSafeInteger(count) && (count ?? -1) >= 0;
    })
    ? options.weeklyCounts
    : undefined;

  return [...characters].sort((a, b) => {
    if (query) {
      const priorityA = getSearchMatchPriority(a, query);
      const priorityB = getSearchMatchPriority(b, query);
      if (priorityA !== priorityB) return priorityA - priorityB;
    }

    if (weeklyCounts) {
      const weeklyDelta = weeklyCounts.get(b.id)! - weeklyCounts.get(a.id)!;
      if (weeklyDelta !== 0) return weeklyDelta;
    }

    const realmDelta = realmSortWeight(a.realmTier) - realmSortWeight(b.realmTier);
    if (realmDelta !== 0) return realmDelta;
    return a.name.localeCompare(b.name, 'zh-CN');
  });
}

export function selectCharacters(
  characters: CharacterRecord[],
  filters: CharacterFilters,
  sort: Omit<CharacterSortOptions, 'query'>,
): CharacterRecord[] {
  return sortCharacters(filterCharacters(characters, filters), {
    ...sort,
    query: filters.query,
  });
}
