import type { VersionKey } from '@/modules/catalog/versioning';
import type { CharacterRecord } from '@/modules/catalog/character/domain';
import type { LoreRecord } from '@/modules/catalog/lore/domain';
import { characterPath } from '@/modules/catalog/character/routes';
import { loreEntryPath } from '@/modules/catalog/lore/routes';

export type CatalogTermLinkTarget =
  | { kind: 'character'; version: VersionKey; name: string }
  | { kind: 'lore'; version: VersionKey; entry: Pick<LoreRecord, 'id' | 'category' | 'title'> };

export type CatalogTermLink = {
  terms: readonly string[];
  href: string;
  target?: CatalogTermLinkTarget;
};

export type CharacterTermLinkSource = Pick<CharacterRecord, 'name' | 'aliases'>;
export type LoreTermLinkSource = Pick<LoreRecord, 'id' | 'category' | 'title' | 'keys'>;

export function buildCharacterTermLinks(
  version: VersionKey,
  characters: readonly CharacterTermLinkSource[],
): CatalogTermLink[] {
  return characters.map((character) => {
    const target: CatalogTermLinkTarget = {
      kind: 'character',
      version,
      name: character.name,
    };

    return {
      terms: [character.name, ...character.aliases].filter(Boolean),
      href: characterPath(version, character.name),
      target,
    };
  });
}

export function buildLoreTermLinks(
  version: VersionKey,
  entries: readonly LoreTermLinkSource[],
): CatalogTermLink[] {
  return entries.map((entry) => {
    const target: CatalogTermLinkTarget = {
      kind: 'lore',
      version,
      entry,
    };

    return {
      terms: [entry.title, ...entry.keys].filter(Boolean),
      href: loreEntryPath(version, entry),
      target,
    };
  });
}
