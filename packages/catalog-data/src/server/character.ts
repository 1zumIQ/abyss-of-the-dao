import 'server-only';

import {
  PUBLISHED_VERSION_KEYS,
  type VersionKey,
} from '@daoyuan/content/versioning';
import {
  loadCharacterTermSummary,
  loadDatasetCharacter,
  loadDatasetIndex,
} from '@daoyuan/data/server';
import {
  CHARACTER_DATA_SCHEMA_VERSION,
  type CharacterData,
  type CharacterLinkEntry,
  type CharacterNavigationEntry,
  type CharacterRecord,
} from '@daoyuan/content/character/domain';
import {
  decodeCharacterRouteName,
  type CharacterRouteParams,
} from '@daoyuan/content/character/routes';
import { projectManagedImagesToAssetOrigin } from './images';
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

/** Character reads that project generated images through the deployment's asset origin. */
export function createCharacterReads(assetOrigin: () => string | null) {
  async function getVersionDataset(versionValue: unknown): Promise<CharacterData> {
    const version = requireWikiCatalogVersion(versionValue);
    const index = await loadDatasetIndex(version);
    const characters = await Promise.all(
      index.characters.map(async (entry) => {
        const file = await loadDatasetCharacter(version, entry.id);
        return projectCharacterAssetOrigin(file.character);
      }),
    );

    return {
      schemaVersion: CHARACTER_DATA_SCHEMA_VERSION,
      sourceVersion: version,
      generatedAt: index.generatedAt,
      stats: index.stats,
      characters,
    };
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
    return loadCharacterTermSummary(version, character);
  }

  async function getCharacterNavigationEntries(
    versionValue: unknown,
  ): Promise<CharacterNavigationEntry[]> {
    const version = requireWikiCatalogVersion(versionValue);
    const index = await loadDatasetIndex(version);
    return index.characters.map(toNavigationEntry);
  }

  async function resolveCharacterRouteName(
    versionValue: unknown,
    rawName: string,
  ): Promise<CharacterRouteResolution | null> {
    const version = requireWikiCatalogVersion(versionValue);
    const decodedName = decodeCharacterRouteName(rawName).trim();
    if (!decodedName) return null;

    const index = await loadDatasetIndex(version);
    const entry = index.characters.find((item) => (
      item.name === decodedName || item.aliases.includes(decodedName)
    ));
    if (!entry) return null;

    const file = await loadDatasetCharacter(version, entry.id);
    const character = projectCharacterAssetOrigin(file.character);
    return {
      character,
      canonicalName: character.name,
      matchedBy: character.name === decodedName ? 'name' : 'alias',
    };
  }

  async function getCharacterRouteContext(
    versionValue: unknown,
    rawName: string,
  ): Promise<CharacterRouteContext | null> {
    const resolution = await resolveCharacterRouteName(versionValue, rawName);
    if (!resolution) return null;

    const [availability, charactersForNavigation] = await Promise.all([
      getCharacterVersionAvailability(resolution.canonicalName),
      getCharacterNavigationEntries(versionValue),
    ]);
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

    for (const version of PUBLISHED_VERSION_KEYS) {
      const index = await loadDatasetIndex(version);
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
    const decodedName = decodeCharacterRouteName(nameValue).trim();
    if (!decodedName) return null;

    const matches: Array<{
      version: VersionKey;
      canonicalName: string;
      matchedBy: 'name' | 'alias';
    }> = [];

    for (const version of PUBLISHED_VERSION_KEYS) {
      const index = await loadDatasetIndex(version);
      const entry = index.characters.find((item) => (
        item.name === decodedName || item.aliases.includes(decodedName)
      ));
      if (!entry) continue;
      matches.push({
        version,
        canonicalName: entry.name,
        matchedBy: entry.name === decodedName ? 'name' : 'alias',
      });
    }

    if (matches.length === 0) return null;

    const canonicalMatch = matches.find((item) => item.matchedBy === 'name') ?? matches[0];
    return {
      canonicalName: canonicalMatch.canonicalName,
      matchedBy: canonicalMatch.matchedBy,
      versions: matches.map((item) => item.version),
    };
  }

  async function getAllKnownCharacterLinks(): Promise<CharacterLinkEntry[]> {
    const byName = new Map<string, Set<string>>();

    for (const version of PUBLISHED_VERSION_KEYS) {
      const index = await loadDatasetIndex(version);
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
