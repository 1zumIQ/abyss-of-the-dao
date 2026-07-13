import 'server-only';

import { CONCRETE_VERSION_KEYS, normalizeVersionKey, type VersionKey } from '../config/versions';
import type { CharacterData, CharacterRecord } from '../domain/character';
import { decodeCharacterRouteName, type CharacterRouteParams } from '../domain/characterRoute';
import type { LoreCategory } from '../domain/lore';
import { loadDatasetCharacter, loadDatasetIndex, loadLoreIndex } from './dataset';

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
  versionsWithCharacter: VersionKey[];
  charactersForNavigation: CharacterNavigationEntry[];
  loreEntriesForLinks: CharacterModalLoreLinkEntry[];
};

export type ModalCharacterRouteData =
  | ({ kind: 'found' } & CharacterDetailRouteData)
  | {
    kind: 'missing-in-version';
    version: VersionKey;
    canonicalName: string;
    matchedBy: 'name' | 'alias';
    versionsWithCharacter: VersionKey[];
  };

type CharacterRouteParamOptions = {
  includeAliases?: boolean;
};

export type CharacterModalLoreLinkEntry = {
  id: number;
  category: LoreCategory;
  title: string;
  keys: string[];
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

export async function getCharacterById(
  versionValue: unknown,
  idValue: unknown,
): Promise<CharacterRecord | null> {
  const version = requireServerVersion(versionValue);
  const characterId = parseCharacterId(idValue);
  if (characterId === undefined) return null;

  const index = await loadDatasetIndex(version);
  const entry = index.characters.find((item) => item.id === characterId);
  if (!entry) return null;

  return (await loadDatasetCharacter(version, entry.id)).character;
}

export async function getCharacterNavigationEntries(versionValue: unknown): Promise<CharacterNavigationEntry[]> {
  const version = requireServerVersion(versionValue);
  const index = await loadDatasetIndex(version);
  return index.characters.map((item) => ({
    id: item.id,
    name: item.name,
    aliases: [...item.aliases],
  }));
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

  const [file, loreEntriesForLinks] = await Promise.all([
    loadDatasetCharacter(version, entry.id),
    getCharacterModalLoreLinkEntries(version),
  ]);
  return {
    version,
    character: file.character,
    canonicalName: file.character.name,
    matchedBy: file.character.name === decodedName ? 'name' : 'alias',
    versionsWithCharacter: await getCharacterVersionKeys(file.character.name),
    charactersForNavigation: index.characters.map((item) => ({
      id: item.id,
      name: item.name,
      aliases: [...item.aliases],
    })),
    loreEntriesForLinks,
  };
}

export async function getModalCharacterRouteData(
  versionValue: unknown,
  rawName: string,
): Promise<ModalCharacterRouteData | null> {
  const version = requireServerVersion(versionValue);
  const detailRouteData = await getCharacterDetailRouteData(version, rawName);
  if (detailRouteData) {
    return {
      kind: 'found',
      ...detailRouteData,
    };
  }

  const decodedName = decodeCharacterRouteName(rawName).trim();
  if (!decodedName) return null;

  const availability = await getCharacterVersionAvailability(decodedName);
  if (!availability) return null;

  return {
    kind: 'missing-in-version',
    version,
    canonicalName: availability.canonicalName,
    matchedBy: availability.matchedBy,
    versionsWithCharacter: availability.versions,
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

export async function getAllModalCharacterRouteParams(): Promise<CharacterRouteParams[]> {
  const names = new Set<string>();

  for (const version of CONCRETE_VERSION_KEYS) {
    const index = await loadDatasetIndex(version);
    for (const character of index.characters) {
      names.add(character.name);
    }
  }

  return CONCRETE_VERSION_KEYS.flatMap((version) => (
    Array.from(names, (name) => ({ version, name }))
  ));
}

export async function getCharacterLoreLinkEntries(versionValue: unknown): Promise<CharacterModalLoreLinkEntry[]> {
  const version = requireServerVersion(versionValue);
  return getCharacterModalLoreLinkEntries(version);
}

async function getCharacterVersionKeys(nameValue: string): Promise<VersionKey[]> {
  const availability = await getCharacterVersionAvailability(nameValue);
  return availability?.versions ?? [];
}

async function getCharacterModalLoreLinkEntries(version: VersionKey): Promise<CharacterModalLoreLinkEntry[]> {
  const loreIndex = await loadLoreIndex(version);
  return loreIndex.entries.map((entry) => ({
    id: entry.id,
    category: entry.category,
    title: entry.title,
    keys: [...entry.keys],
  }));
}

async function getCharacterVersionAvailability(nameValue: string): Promise<{
  canonicalName: string;
  matchedBy: 'name' | 'alias';
  versions: VersionKey[];
} | null> {
  const decodedName = decodeCharacterRouteName(nameValue).trim();
  if (!decodedName) return null;

  const matches: {
    version: VersionKey;
    canonicalName: string;
    matchedBy: 'name' | 'alias';
  }[] = [];

  for (const version of CONCRETE_VERSION_KEYS) {
    const index = await loadDatasetIndex(version);
    const entry = index.characters.find((item) => item.name === decodedName || item.aliases.includes(decodedName));
    if (!entry) continue;
    matches.push({
      version,
      canonicalName: entry.name,
      matchedBy: entry.name === decodedName ? 'name' : 'alias',
    });
  }

  if (matches.length === 0) return null;

  const exactMatch = matches.find((item) => item.matchedBy === 'name');
  const canonicalMatch = exactMatch ?? matches[0];

  return {
    canonicalName: canonicalMatch.canonicalName,
    matchedBy: canonicalMatch.matchedBy,
    versions: matches.map((item) => item.version),
  };
}

function requireServerVersion(value: unknown): VersionKey {
  const version = normalizeVersionKey(value);
  if (!version) {
    throw new Error('Invalid version');
  }
  return version;
}

function parseCharacterId(value: unknown): number | undefined {
  const raw = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : '';
  if (!/^\d+$/.test(raw)) return undefined;

  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) ? parsed : undefined;
}
