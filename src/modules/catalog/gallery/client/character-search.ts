import { characterAffiliations, type CharacterRecord } from '@/modules/catalog/character/domain';
import { buildSearchText, normalizeSearchQuery, searchMatchPriority } from '@/modules/catalog/search';

const characterSearchTextCache = new WeakMap<CharacterRecord, string>();

export function characterSearchText(character: CharacterRecord): string {
  const cached = characterSearchTextCache.get(character);
  if (cached !== undefined) return cached;

  const searchText = buildSearchText([
    character.name,
    ...character.aliases,
    character.affiliation,
    ...characterAffiliations(character),
    character.realm,
    character.realmTier,
    character.rawText,
  ]);

  characterSearchTextCache.set(character, searchText);
  return searchText;
}

export function characterSearchRelevance(character: CharacterRecord, query: string): number {
  const normalizedQuery = normalizeSearchQuery(query);

  return searchMatchPriority(normalizedQuery, {
    primaryText: character.name,
    importantParts: [
      ...character.aliases,
      character.affiliation,
      ...characterAffiliations(character),
      character.realm,
      character.realmTier,
    ],
    fullText: characterSearchText(character),
  });
}
