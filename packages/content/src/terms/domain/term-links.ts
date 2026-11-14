import type { VersionKey } from '@daoyuan/content/versioning';
import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import type { LoreRecord } from '@daoyuan/content/lore/domain';
import { characterPath } from '@daoyuan/content/character/routes';
import { loreEntryPath } from '@daoyuan/content/lore/routes';

/** What a link names, which its term card shows: a character, or a Lore entry and its category. */
export type CatalogTermLinkTarget =
  | Readonly<{ kind: 'character'; name: string }>
  | Readonly<{ kind: 'lore'; entry: Readonly<{ title: string; category?: string }> }>;

/** The terms of an entry, its title and aliases, linked to the entry's page. */
export type CatalogTermLink = {
  terms: readonly string[];
  href: string;
  target?: CatalogTermLinkTarget;
};

/** What a body links: characters and Lore entries, each to its own page. */
export type CatalogTermLinks = Readonly<{
  characters: readonly CatalogTermLink[];
  lore: readonly CatalogTermLink[];
}>;

export type CharacterTermLinkSource = Pick<CharacterRecord, 'name' | 'aliases'>;
export type LoreTermLinkSource = Pick<LoreRecord, 'id' | 'category' | 'title' | 'keys'>;

/** A character's name and aliases, linked to `href`. */
export function characterTermLink(href: string, character: CharacterTermLinkSource): CatalogTermLink {
  return {
    terms: [character.name, ...character.aliases].filter(Boolean),
    href,
    target: { kind: 'character', name: character.name },
  };
}

/** A Lore entry's title and keys, linked to `href`. */
export function loreTermLink(
  href: string,
  entry: Readonly<{ title: string; category?: string; keys: readonly string[] }>,
): CatalogTermLink {
  return {
    terms: [entry.title, ...entry.keys].filter(Boolean),
    href,
    target: { kind: 'lore', entry: { title: entry.title, category: entry.category } },
  };
}

/** A version's characters and Lore entries, linked to their routes under the version. */
export function buildVersionTermLinks(
  version: VersionKey,
  sources: Readonly<{ characters: readonly CharacterTermLinkSource[]; lore: readonly LoreTermLinkSource[] }>,
): CatalogTermLinks {
  return {
    characters: sources.characters.map((character) => characterTermLink(characterPath(version, character.name), character)),
    lore: sources.lore.map((entry) => loreTermLink(loreEntryPath(version, entry), entry)),
  };
}
