import type { CharacterNavigationEntry } from '@daoyuan/content/character/domain';
import type { CharacterTermLinkSource, LoreTermLinkSource } from '@daoyuan/content/terms/domain';
import { versionTermLinkSourcesInBody } from '@daoyuan/content/terms/markdown-text';
import type { VersionKey } from '@daoyuan/content/versioning';

/** What the page or Modal of a body links: of its version's characters and Lore, those the body names. */
export type BodyLinkSources = {
  characterLinks: CharacterTermLinkSource[];
  loreEntriesForLinks: LoreTermLinkSource[];
};

export function bodyLinkSources(
  version: VersionKey,
  body: string,
  characters: readonly CharacterNavigationEntry[],
  lore: readonly LoreTermLinkSource[],
): BodyLinkSources {
  const linkable = versionTermLinkSourcesInBody(version, body, { characters, lore });
  return {
    characterLinks: linkable.characters.map(({ name, aliases }) => ({ name, aliases })),
    loreEntriesForLinks: linkable.lore,
  };
}
