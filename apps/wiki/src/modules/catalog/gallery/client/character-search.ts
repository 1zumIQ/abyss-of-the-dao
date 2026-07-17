import { characterAffiliations } from '@daoyuan/catalog/character/domain';
import { normalizeSearchQuery, searchMatchPriority } from '@daoyuan/catalog/search';
import type { GalleryCharacter } from '@/modules/catalog/gallery/contracts';

export function characterSearchText(character: GalleryCharacter): string {
  return character.searchText;
}

export function characterSearchRelevance(character: GalleryCharacter, query: string): number {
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
