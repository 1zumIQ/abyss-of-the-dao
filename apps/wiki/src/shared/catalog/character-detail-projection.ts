import 'server-only';

import type { CharacterNavigationEntry } from '@daoyuan/content/character/domain';
import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import { characterPath } from '@daoyuan/content/character/routes';
import type { LoreIndexEntry } from '@daoyuan/content/lore/domain';
import type { CharacterTermLinkSource, LoreTermLinkSource } from '@daoyuan/content/terms/domain';
import { versionTermLinkSourcesInBody } from '@daoyuan/content/terms/markdown-text';
import type { VersionKey } from '@daoyuan/content/versioning';
import type { CatalogReader, CharacterRouteContext } from '@/shared/catalog/reader';
import type { CharacterRouteResolution } from '@/shared/catalog/character-reads';
import { listNeighbours, type ListNeighbours } from '@/shared/catalog/list-neighbours';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

type CharacterLoreLinkEntry = Pick<
  LoreIndexEntry,
  'id' | 'category' | 'title' | 'keys'
>;

export type CharacterDetailRouteData = CharacterRouteContext & {
  version: VersionKey;
  loreEntriesForLinks: CharacterLoreLinkEntry[];
};

export function getCharacterDetailRouteData(
  catalog: CatalogReader,
  versionValue: unknown,
  rawName: string,
): Promise<CharacterDetailRouteData | null> {
  return runPromise(Effect.gen(function* () {
    const [context, loreData] = yield* Effect.all([
      portStep(() => catalog.getCharacterRouteContext(versionValue, rawName)),
      portStep(() => catalog.getLoreIndexData(versionValue)),
    ], { concurrency: 'unbounded' });
    if (!context) return null;

    return {
      ...context,
      version: loreData.version,
      loreEntriesForLinks: loreData.entries.map((entry) => ({
        id: entry.id,
        category: entry.category,
        title: entry.title,
        keys: [...entry.keys],
      })),
    };
  }));
}

/** A character beside the page's in its version's order, which the bottom bar links. */
type CharacterNeighbour = Readonly<{ name: string; path: string }>;

/**
 * A standalone character page's data: the character, the neighbours its
 * bottom bar steps to in its version's order, and of its version's
 * characters and Lore only those its body can link. Unlike the Modal, which
 * steps through the whole version, the page does not carry the version.
 */
export type CharacterPageRouteData = CharacterRouteResolution & {
  version: VersionKey;
  neighbours: ListNeighbours<CharacterNeighbour>;
  characterLinks: CharacterTermLinkSource[];
  loreEntriesForLinks: LoreTermLinkSource[];
};

function characterNeighbours(
  version: VersionKey,
  character: Pick<CharacterRecord, 'id' | 'name'>,
  versionCharacters: readonly CharacterNavigationEntry[],
): ListNeighbours<CharacterNeighbour> {
  const { previous, next } = listNeighbours(
    versionCharacters,
    versionCharacters.findIndex((item) => item.name === character.name || item.id === character.id),
  );
  const neighbour = (item: CharacterNavigationEntry | null) => (
    item && { name: item.name, path: characterPath(version, item.name) }
  );
  return { previous: neighbour(previous), next: neighbour(next) };
}

export function getCharacterPageRouteData(
  catalog: CatalogReader,
  versionValue: unknown,
  rawName: string,
): Promise<CharacterPageRouteData | null> {
  return runPromise(Effect.gen(function* () {
    const routeData = yield* portStep(() => getCharacterDetailRouteData(catalog, versionValue, rawName));
    if (!routeData) return null;

    const { version, character, canonicalName, matchedBy, charactersForNavigation } = routeData;
    const linkable = versionTermLinkSourcesInBody(version, character.rawText, {
      characters: charactersForNavigation,
      lore: routeData.loreEntriesForLinks,
    });

    return {
      character,
      canonicalName,
      matchedBy,
      version,
      neighbours: characterNeighbours(version, character, charactersForNavigation),
      characterLinks: linkable.characters.map(({ name, aliases }) => ({ name, aliases })),
      loreEntriesForLinks: linkable.lore,
    };
  }));
}
