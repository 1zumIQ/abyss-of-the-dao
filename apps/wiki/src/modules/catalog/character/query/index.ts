import 'server-only';

import {
  PUBLISHED_VERSION_KEYS,
  normalizeVersionKey,
  type VersionKey,
} from '@daoyuan/catalog/versioning';
import {
  loadCharacterTermSummary,
  loadDatasetCharacter,
  loadDatasetIndex,
} from '@daoyuan/catalog-data/server';
import {
  CHARACTER_DATA_SCHEMA_VERSION,
  type CharacterData,
  type CharacterLinkEntry,
  type CharacterNavigationEntry,
  type CharacterRecord,
} from '@daoyuan/catalog/character/domain';
import {
  decodeCharacterRouteName,
  type CharacterRouteParams,
} from '@daoyuan/catalog/character/routes';
import {
  projectAssetUrl,
} from '@/platform/assets/config';
import {
  parseWikiProviderAssetOriginConfig,
} from '#wiki/provider/assets';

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

export async function getVersionDataset(versionValue: unknown): Promise<CharacterData> {
  const version = requireServerVersion(versionValue);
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

export async function findDatasetCharacterByName(
  versionValue: unknown,
  nameValue: string,
): Promise<CharacterRecord | null> {
  return (await resolveCharacterRouteName(versionValue, nameValue))?.character ?? null;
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

  return projectCharacterAssetOrigin((await loadDatasetCharacter(version, entry.id)).character);
}

export async function getCharacterTermSummary(
  versionValue: unknown,
  character: CharacterRecord,
): Promise<string> {
  const version = requireServerVersion(versionValue);
  return loadCharacterTermSummary(version, character);
}

export async function getCharacterNavigationEntries(
  versionValue: unknown,
): Promise<CharacterNavigationEntry[]> {
  const version = requireServerVersion(versionValue);
  const index = await loadDatasetIndex(version);
  return index.characters.map(toNavigationEntry);
}

export async function resolveCharacterRouteName(
  versionValue: unknown,
  rawName: string,
): Promise<CharacterRouteResolution | null> {
  const version = requireServerVersion(versionValue);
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

export async function getCharacterRouteContext(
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

export async function getAllCharacterRouteParams(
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

export async function getCharacterVersionAvailability(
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

export async function getAllKnownCharacterLinks(): Promise<CharacterLinkEntry[]> {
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

function toNavigationEntry(entry: CharacterNavigationEntry): CharacterNavigationEntry {
  return {
    id: entry.id,
    name: entry.name,
    aliases: [...entry.aliases],
  };
}

function requireServerVersion(value: unknown): VersionKey {
  const version = normalizeVersionKey(value);
  if (!version) throw new Error('Invalid version');
  return version;
}

function parseCharacterId(value: unknown): number | undefined {
  const raw = typeof value === 'number'
    ? String(value)
    : typeof value === 'string'
      ? value.trim()
      : '';
  if (!/^\d+$/.test(raw)) return undefined;

  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) ? parsed : undefined;
}

export function projectCharacterAssetOrigin(
  character: CharacterRecord,
  origin: string | null = parseWikiProviderAssetOriginConfig(process.env).origin,
): CharacterRecord {
  if (!origin) return character;

  const projectPortrait = (portrait: CharacterRecord['portraits']['default'][number]) => ({
    ...portrait,
    url: projectAssetUrl(portrait.url, origin),
    og: {
      ...portrait.og,
      url: projectAssetUrl(portrait.og.url, origin),
    },
  });
  return {
    ...character,
    portraits: {
      default: character.portraits.default.map(projectPortrait),
      female: character.portraits.female.map(projectPortrait),
      special: character.portraits.special.map(projectPortrait),
    },
  };
}
