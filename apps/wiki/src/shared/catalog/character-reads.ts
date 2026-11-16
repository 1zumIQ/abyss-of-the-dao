import 'server-only';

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
import {
  decodeCharacterRouteName,
  type CharacterRouteParams,
} from '@daoyuan/content/character/routes';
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

type CharacterRouteParamOptions = {
  includeAliases?: boolean;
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
  async function getVersionDataset(versionValue: unknown): Promise<CharacterData> {
    const version = requireWikiCatalogVersion(versionValue);
    const dataset = await loadCharacterDataset(source, version);
    return { ...dataset, characters: dataset.characters.map(projectCharacterAssetOrigin) };
  }

  async function findDatasetCharacterByName(
    versionValue: unknown,
    nameValue: string,
  ): Promise<CharacterRecord | null> {
    return (await resolveCharacterRouteName(versionValue, nameValue))?.character ?? null;
  }

  async function getCharacterTermSummary(
    versionValue: unknown,
    character: CharacterRecord,
  ): Promise<string> {
    const version = requireWikiCatalogVersion(versionValue);
    return loadCharacterTermSummary(source, version, character);
  }

  async function getCharacterNavigationEntries(
    versionValue: unknown,
  ): Promise<CharacterNavigationEntry[]> {
    const version = requireWikiCatalogVersion(versionValue);
    const index = await source.loadDatasetIndex(version);
    return index.characters.map(toNavigationEntry);
  }

  async function resolveCharacterRouteName(
    versionValue: unknown,
    rawName: string,
  ): Promise<CharacterRouteResolution | null> {
    const version = requireWikiCatalogVersion(versionValue);
    const decodedName = decodeCharacterRouteName(rawName).trim();
    if (!decodedName) return null;

    const found = await findCharacterByName(source, version, decodedName);
    if (!found) return null;
    const character = projectCharacterAssetOrigin(found);
    return {
      character,
      canonicalName: character.name,
      matchedBy: character.name === decodedName ? 'name' : 'alias',
    };
  }

  /** Every published version's index, oldest first, read together. */
  async function loadPublishedIndexes(): Promise<Array<{ version: VersionKey; index: DatasetIndex }>> {
    const versions = await publishedVersions();
    return Promise.all(versions.map(async (version) => ({
      version,
      index: await source.loadDatasetIndex(version),
    })));
  }

  async function getCharacterRouteContext(
    versionValue: unknown,
    rawName: string,
  ): Promise<CharacterRouteContext | null> {
    // The availability and navigation reads do not depend on the resolved
    // name's records, so they start with the resolution instead of after it.
    const resolving = resolveCharacterRouteName(versionValue, rawName);
    const indexesLoading = loadPublishedIndexes();
    const navigationLoading = getCharacterNavigationEntries(versionValue);
    // A missing name settles before them; their outcome is then irrelevant.
    indexesLoading.catch(() => undefined);
    navigationLoading.catch(() => undefined);

    const resolution = await resolving;
    if (!resolution) return null;

    const [indexes, charactersForNavigation] = await Promise.all([indexesLoading, navigationLoading]);
    const availability = availabilityOfName(indexes, resolution.canonicalName);
    if (!availability) return null;

    return {
      ...resolution,
      versionsWithCharacter: availability.versions,
      charactersForNavigation,
    };
  }

  async function getAllCharacterRouteParams(
    options: CharacterRouteParamOptions = {},
  ): Promise<CharacterRouteParams[]> {
    const params: CharacterRouteParams[] = [];

    for (const { version, index } of await loadPublishedIndexes()) {
      for (const character of index.characters) {
        params.push({ version, name: character.name });
        if (options.includeAliases) {
          for (const alias of character.aliases) {
            params.push({ version, name: alias });
          }
        }
      }
    }

    return params;
  }

  async function getCharacterVersionAvailability(
    nameValue: string,
  ): Promise<CharacterVersionAvailability | null> {
    if (!decodeCharacterRouteName(nameValue).trim()) return null;
    return availabilityOfName(await loadPublishedIndexes(), nameValue);
  }

  async function getAllKnownCharacterLinks(): Promise<CharacterLinkEntry[]> {
    const byName = new Map<string, Set<string>>();

    for (const { index } of await loadPublishedIndexes()) {
      for (const character of index.characters) {
        const aliases = byName.get(character.name) ?? new Set<string>();
        for (const alias of character.aliases) {
          if (alias) aliases.add(alias);
        }
        byName.set(character.name, aliases);
      }
    }

    return Array.from(byName, ([name, aliases]) => ({
      name,
      aliases: Array.from(aliases),
    }));
  }

  function projectCharacterAssetOrigin(character: CharacterRecord): CharacterRecord {
    return {
      ...character,
      images: projectManagedImagesToAssetOrigin(character.images, assetOrigin()),
    };
  }

  return Object.freeze({
    getVersionDataset,
    findDatasetCharacterByName,
    getCharacterTermSummary,
    getCharacterNavigationEntries,
    resolveCharacterRouteName,
    getCharacterRouteContext,
    getAllCharacterRouteParams,
    getCharacterVersionAvailability,
    getAllKnownCharacterLinks,
  });
}
