import 'server-only';

import { CONCRETE_VERSION_KEYS, normalizeVersionKey, type VersionKey } from '../config/versions';
import type { CharacterData, CharacterRecord } from '../domain/character';
import { decodeCharacterRouteName, type CharacterRouteParams } from '../domain/characterRoute';
import { loadDatasetCharacter, loadDatasetIndex } from './dataset';

export type CharacterRouteResolution = {
  character: CharacterRecord;
  canonicalName: string;
  matchedBy: 'name' | 'alias';
};

export type CharacterNavigationEntry = {
  id: number;
  name: string;
  aliases: string[];
};

export type CharacterDetailRouteData = CharacterRouteResolution & {
  version: VersionKey;
  charactersForNavigation: CharacterNavigationEntry[];
};

type CharacterRouteParamOptions = {
  includeAliases?: boolean;
};

export async function getVersionDataset(versionValue: unknown): Promise<CharacterData> {
  const version = requireServerVersion(versionValue);
  const index = await loadDatasetIndex(version);
  const characters = await Promise.all(
    index.characters.map(async (entry) => {
      const file = await loadDatasetCharacter(version, entry.id);
      return file.character;
    }),
  );

  return {
    schemaVersion: 2,
    sourceVersion: version,
    generatedAt: index.generatedAt,
    stats: index.stats,
    characters,
  };
}

export async function getCharacterByCanonicalName(
  versionValue: unknown,
  nameValue: string,
): Promise<CharacterRecord | null> {
  const resolution = await resolveCharacterRouteName(versionValue, nameValue);
  if (!resolution || resolution.matchedBy !== 'name') return null;
  return resolution.character;
}

export async function getCharacterDetailRouteData(
  versionValue: unknown,
  rawName: string,
): Promise<CharacterDetailRouteData | null> {
  const version = requireServerVersion(versionValue);
  const decodedName = decodeCharacterRouteName(rawName).trim();
  if (!decodedName) return null;

  const index = await loadDatasetIndex(version);
  const entry = index.characters.find((item) => item.name === decodedName || item.aliases.includes(decodedName));
  if (!entry) return null;

  const file = await loadDatasetCharacter(version, entry.id);
  return {
    version,
    character: file.character,
    canonicalName: file.character.name,
    matchedBy: file.character.name === decodedName ? 'name' : 'alias',
    charactersForNavigation: index.characters.map((item) => ({
      id: item.id,
      name: item.name,
      aliases: [...item.aliases],
    })),
  };
}

export async function resolveCharacterRouteName(
  versionValue: unknown,
  rawName: string,
): Promise<CharacterRouteResolution | null> {
  const version = requireServerVersion(versionValue);
  const decodedName = decodeCharacterRouteName(rawName).trim();
  if (!decodedName) return null;

  const index = await loadDatasetIndex(version);
  const entry = index.characters.find((item) => item.name === decodedName || item.aliases.includes(decodedName));
  if (!entry) return null;

  const file = await loadDatasetCharacter(version, entry.id);
  return {
    character: file.character,
    canonicalName: file.character.name,
    matchedBy: file.character.name === decodedName ? 'name' : 'alias',
  };
}

export async function getAllCharacterRouteParams(options: CharacterRouteParamOptions = {}): Promise<CharacterRouteParams[]> {
  const params: CharacterRouteParams[] = [];

  for (const version of CONCRETE_VERSION_KEYS) {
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

function requireServerVersion(value: unknown): VersionKey {
  const version = normalizeVersionKey(value);
  if (!version) {
    throw new Error('Invalid version');
  }
  return version;
}
