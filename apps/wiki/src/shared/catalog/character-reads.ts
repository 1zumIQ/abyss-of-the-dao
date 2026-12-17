import 'server-only';

import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';

import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';

import type { VersionKey } from '@daoyuan/content/versioning';
import { resolveCharacterAvailability } from './character-availability';
import {
  findCharacterByName,
  loadCharacterDataset,
  loadCharacterTermSummary,
  type CatalogSource,
} from '@daoyuan/data/server/catalog';
import {
  characterNavigationEntry,
  type CharacterData,
  type CharacterLinkEntry,
  type CharacterNavigationEntry,
} from '@daoyuan/content/character/domain';
import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import { decodeCharacterRouteName } from '@daoyuan/content/character/routes';
import { projectManagedImagesToAssetOrigin } from './image-origin';
import { requireWikiCatalogVersion } from './version';

export type CharacterRouteResolution = {
  character: CharacterRecord;
  canonicalName: string;
  matchedBy: 'name' | 'alias';
};

export type CharacterRouteContext = CharacterRouteResolution & {
  versionsWithCharacter: VersionKey[];
  charactersForNavigation: CharacterNavigationEntry[];
};

/** Character reads that project catalog images through the deployment's asset origin. */
export function createCharacterReads(
  source: CatalogSource,
  assetOrigin: () => string | null,
  publishedVersions: () => Promise<readonly VersionKey[]>,
) {
  const getVersionDataset = Effect.fn('wiki.character-reads.version-dataset')(function* (versionValue: unknown) {
    const version = requireWikiCatalogVersion(versionValue);
    const dataset = yield* portStep(() => loadCharacterDataset(source, version));
    return { ...dataset, characters: dataset.characters.map(projectCharacterAssetOrigin) } satisfies CharacterData;
  });

  const findDatasetCharacterByName = Effect.fn('wiki.character-reads.find-by-name')(function* (
    versionValue: unknown,
    nameValue: string,
  ) {
    return (yield* resolveCharacterRouteName(versionValue, nameValue))?.character ?? null;
  });

  const getCharacterTermSummary = Effect.fn('wiki.character-reads.term-summary')(function* (
    versionValue: unknown,
    character: CharacterRecord,
  ) {
    const version = requireWikiCatalogVersion(versionValue);
    return yield* portStep(() => loadCharacterTermSummary(source, version, character));
  });

  const getCharacterNavigationEntries = Effect.fn('wiki.character-reads.navigation-entries')(function* (
    versionValue: unknown,
  ) {
    const version = requireWikiCatalogVersion(versionValue);
    const index = yield* portStep(() => source.loadDatasetIndex(version));
    return index.characters.map(characterNavigationEntry);
  });

  const resolveCharacterRouteName = Effect.fn('wiki.character-reads.resolve-route-name')(function* (
    versionValue: unknown,
    rawName: string,
  ) {
    const version = requireWikiCatalogVersion(versionValue);
    const decodedName = decodeCharacterRouteName(rawName).trim();
    if (!decodedName) return null;

    const found = yield* portStep(() => findCharacterByName(source, version, decodedName));
    if (!found) return null;
    const character = projectCharacterAssetOrigin(found);
    return {
      character,
      canonicalName: character.name,
      matchedBy: character.name === decodedName ? 'name' : 'alias',
    } satisfies CharacterRouteResolution;
  });

  /** Every published version's index, oldest first, read together. */
  const loadPublishedIndexes = Effect.fn('wiki.character-reads.published-indexes')(function* () {
    const versions = yield* portStep(() => publishedVersions());
    const pairs = yield* Effect.forEach(versions, (version) => Effect.map(
      portStep(() => source.loadDatasetIndex(version)),
      (index) => [version, index] as const,
    ), { concurrency: 'unbounded' });
    return new Map(pairs);
  });

  const getCharacterRouteContext = Effect.fn('wiki.character-reads.route-context')(function* (
    versionValue: unknown,
    rawName: string,
  ) {
    // The availability and navigation reads do not depend on the resolved
    // name's records, so they start with the resolution instead of after it.
    // A missing name settles before them, and ending the read stops them;
    // a resolved name joins both below, where a failure surfaces to the caller.
    const indexesLoading = yield* Effect.forkChild(loadPublishedIndexes(), { startImmediately: true });
    const navigationLoading = yield* Effect.forkChild(getCharacterNavigationEntries(versionValue), { startImmediately: true });
    const resolution = yield* resolveCharacterRouteName(versionValue, rawName);
    if (!resolution) return null;

    const [indexes, charactersForNavigation] = yield* Effect.all([
      Fiber.join(indexesLoading),
      Fiber.join(navigationLoading),
    ]);
    const availability = resolveCharacterAvailability(indexes, resolution.canonicalName, resolution.character.id);
    if (!availability) return null;

    return {
      ...resolution,
      versionsWithCharacter: availability.versions,
      charactersForNavigation,
    } satisfies CharacterRouteContext;
  });

  const getCharacterVersionAvailability = Effect.fn('wiki.character-reads.version-availability')(function* (
    nameValue: string,
  ) {
    const name = decodeCharacterRouteName(nameValue).trim();
    return name ? resolveCharacterAvailability(yield* loadPublishedIndexes(), name) : null;
  });

  const getAllKnownCharacterLinks = Effect.fn('wiki.character-reads.known-character-links')(function* () {
    const byName = new Map<string, Set<string>>();

    for (const index of (yield* loadPublishedIndexes()).values()) {
      for (const character of index.characters) {
        const aliases = byName.get(character.name) ?? new Set<string>();
        for (const alias of character.aliases) {
          if (alias) aliases.add(alias);
        }
        byName.set(character.name, aliases);
      }
    }

    return Array.from(byName, ([name, aliases]): CharacterLinkEntry => ({
      name,
      aliases: Array.from(aliases),
    }));
  });

  function projectCharacterAssetOrigin(character: CharacterRecord): CharacterRecord {
    return {
      ...character,
      images: projectManagedImagesToAssetOrigin(character.images, assetOrigin()),
    };
  }

  return Object.freeze({
    getVersionDataset: promiseFunction(getVersionDataset),
    findDatasetCharacterByName: promiseFunction(findDatasetCharacterByName),
    getCharacterTermSummary: promiseFunction(getCharacterTermSummary),
    getCharacterNavigationEntries: promiseFunction(getCharacterNavigationEntries),
    resolveCharacterRouteName: promiseFunction(resolveCharacterRouteName),
    getCharacterRouteContext: promiseFunction(getCharacterRouteContext),
    getCharacterVersionAvailability: promiseFunction(getCharacterVersionAvailability),
    getAllKnownCharacterLinks: promiseFunction(getAllKnownCharacterLinks),
  });
}
