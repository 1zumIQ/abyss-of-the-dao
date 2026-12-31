import type { VersionKey } from '@daoyuan/content/versioning';
import type { CharacterLinkEntry } from '@daoyuan/content/character/domain';
import type { LoreIndexEntry } from '@daoyuan/content/lore/domain';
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

export type CharacterTermLinkSource = CharacterLinkEntry;
export type LoreTermLinkSource = LoreIndexEntry;

/** What links to a character: its name, then its aliases. */
export function characterTerms({ name, aliases }: Readonly<{ name: string; aliases: readonly string[] }>): string[] {
  return [name, ...aliases].filter(Boolean);
}

/** What links to a Lore entry: its title, then its keys. */
export function loreTerms({ title, keys }: Readonly<{ title: string; keys: readonly string[] }>): string[] {
  return [title, ...keys].filter(Boolean);
}

/** A character's terms, linked to `href`. */
export function characterTermLink(href: string, character: CharacterTermLinkSource): CatalogTermLink {
  return {
    terms: characterTerms(character),
    href,
    target: { kind: 'character', name: character.name },
  };
}

/** A Lore entry's terms, linked to `href`. */
export function loreTermLink(
  href: string,
  entry: Readonly<{ title: string; category?: string; keys: readonly string[] }>,
): CatalogTermLink {
  return {
    terms: loreTerms(entry),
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
