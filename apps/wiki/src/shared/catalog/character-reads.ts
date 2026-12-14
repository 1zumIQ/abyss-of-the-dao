import 'server-only';

import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';

import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';

import type { VersionKey } from '@daoyuan/content/versioning';
import type { DatasetIndex } from '@daoyuan/data/artifacts';
import {
  findCharacterByName,
  loadCharacterDataset,
  loadCharacterTermSummary,
  type CatalogSource,
} from '@daoyuan/data/server/catalog';
import type {
  CharacterData,
  CharacterLinkEntry,
  CharacterNavigationEntry,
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

export type CharacterVersionAvailability = {
  canonicalName: string;
  matchedBy: 'name' | 'alias';
  versions: VersionKey[];
  /** The aliases of the latest version that has the character. */
  aliases: string[];
};

export type CharacterRouteContext = CharacterRouteResolution & {
  versionsWithCharacter: VersionKey[];
  charactersForNavigation: CharacterNavigationEntry[];
};

function toNavigationEntry(entry: CharacterNavigationEntry): CharacterNavigationEntry {
  return {
    id: entry.id,
    name: entry.name,
    aliases: [...entry.aliases],
  };
}

/** The published versions whose index lists the name, and the name's canonical form. */
function availabilityOfName(
  indexes: ReadonlyArray<{ version: VersionKey; index: DatasetIndex }>,
  nameValue: string,
): CharacterVersionAvailability | null {
  const decodedName = decodeCharacterRouteName(nameValue).trim();
  if (!decodedName) return null;

  const matches: Array<{
    version: VersionKey;
    canonicalName: string;
    matchedBy: 'name' | 'alias';
    aliases: readonly string[];
  }> = [];

  for (const { version, index } of indexes) {
    const entry = index.characters.find((item) => (
      item.name === decodedName || item.aliases.includes(decodedName)
    ));
    if (!entry) continue;
    matches.push({
      version,
      canonicalName: entry.name,
      matchedBy: entry.name === decodedName ? 'name' : 'alias',
      // As the version routes them: an alias that names another character is not this one's.
      aliases: entry.aliases.filter((alias) => !index.characters.some((item) => item.name === alias)),
    });
  }

  if (matches.length === 0) return null;

  const canonicalMatch = matches.find((item) => item.matchedBy === 'name') ?? matches[0];
  return {
    canonicalName: canonicalMatch.canonicalName,
    matchedBy: canonicalMatch.matchedBy,
    versions: matches.map((item) => item.version),
    aliases: [...new Set(matches.at(-1)?.aliases ?? [])].sort(),
  };
}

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
    return index.characters.map(toNavigationEntry);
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
    return yield* Effect.forEach(versions, (version) => Effect.map(
      portStep(() => source.loadDatasetIndex(version)),
      (index) => ({ version, index }),
    ), { concurrency: 'unbounded' });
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
    const availability = availabilityOfName(indexes, resolution.canonicalName);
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
    if (!decodeCharacterRouteName(nameValue).trim()) return null;
    return availabilityOfName(yield* loadPublishedIndexes(), nameValue);
  });

  const getAllKnownCharacterLinks = Effect.fn('wiki.character-reads.known-character-links')(function* () {
    const byName = new Map<string, Set<string>>();

    for (const { index } of yield* loadPublishedIndexes()) {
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
