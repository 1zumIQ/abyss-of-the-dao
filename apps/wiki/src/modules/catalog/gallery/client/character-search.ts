import { characterAffiliations } from '@daoyuan/catalog/character/domain';
import { normalizeSearchQuery, searchMatchPriority } from '@daoyuan/catalog/search';
import type { GalleryCharacter } from '@/modules/catalog/gallery/contracts';

export type GallerySearchTextByCharacterId = ReadonlyMap<number, string>;

export function characterSearchText(
  character: GalleryCharacter,
  searchTextByCharacterId: GallerySearchTextByCharacterId,
): string {
  return searchTextByCharacterId.get(character.id) ?? '';
}

export function characterSearchRelevance(
  character: GalleryCharacter,
  query: string,
  searchTextByCharacterId: GallerySearchTextByCharacterId,
): number {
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
    fullText: characterSearchText(character, searchTextByCharacterId),
  });
}
