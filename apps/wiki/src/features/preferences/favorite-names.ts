import { getApplauseCharacterByName } from '@daoyuan/content/character/registry';
import { builtinWikiEntryId, type WikiEntryId } from '@daoyuan/content/wiki-dataset/identity';

/**
 * Favorites stored before entry IDs named characters. A name becomes the
 * permanent registry character, whose number is its builtin ID in every
 * version; names the registry does not know are dropped. Order is kept.
 */
export function favoriteIdsFromNames(names: readonly string[]): WikiEntryId[] {
  const ids = new Set<WikiEntryId>();
  for (const name of names) {
    const character = getApplauseCharacterByName(name);
    if (character) ids.add(builtinWikiEntryId(character.characterId));
  }
  return [...ids];
}
