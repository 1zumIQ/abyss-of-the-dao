import 'server-only';

import type { CharacterNavigationEntry } from '@daoyuan/content/character/domain';
import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import { characterPath } from '@daoyuan/content/character/routes';
import type { VersionKey } from '@daoyuan/content/versioning';
import { bodyLinkSources, type BodyLinkSources } from '@/shared/catalog/body-link-sources';
import type { CatalogReader, CharacterRouteContext } from '@/shared/catalog/reader';
import { listNeighbours, type CharacterNeighbour, type ListNeighbours } from '@/shared/catalog/list-neighbours';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export type CharacterDetailRouteData = CharacterRouteContext & {
  version: VersionKey;
  bodyLinks: BodyLinkSources;
};

export function getCharacterDetailRouteData(
  catalog: CatalogReader,
  version: VersionKey,
  rawName: string,
): Promise<CharacterDetailRouteData | null> {
  return runPromise(Effect.gen(function* () {
    const [context, loreData] = yield* Effect.all([
      portStep(() => catalog.getCharacterRouteContext(version, rawName)),
      portStep(() => catalog.getLoreIndexData(version)),
    ], { concurrency: 'unbounded' });
    if (!context) return null;

    return {
      ...context,
      version,
      bodyLinks: bodyLinkSources(version, context.character.rawText, context.charactersForNavigation, loreData.entries),
    };
  }));
}

/**
 * A standalone character page's data: the character, the neighbours its
 * bottom bar steps to in its version's order, and what its body links. Unlike
 * the Modal, which steps through the whole version, the page does not carry
 * the version.
 */
export type CharacterPageRouteData = Omit<CharacterDetailRouteData, 'charactersForNavigation' | 'versionsWithCharacter'> & {
  neighbours: ListNeighbours<CharacterNeighbour>;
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
  version: VersionKey,
  rawName: string,
): Promise<CharacterPageRouteData | null> {
  return runPromise(Effect.gen(function* () {
    // Only a Modal offers version switches. An unrelated version may be unavailable.
    const [character, navigation, lore] = yield* Effect.all([
      portStep(() => catalog.findDatasetCharacterByName(version, rawName)),
      portStep(() => catalog.getCharacterNavigationEntries(version)),
      portStep(() => catalog.getLoreIndexData(version)),
    ], { concurrency: 'unbounded' });
    if (!character) return null;

    return {
      character,
      version,
      neighbours: characterNeighbours(version, character, navigation),
      bodyLinks: bodyLinkSources(version, character.rawText, navigation, lore.entries),
    };
  }));
}
