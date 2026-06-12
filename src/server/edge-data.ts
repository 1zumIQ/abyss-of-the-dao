import type { CharacterRecord } from '../../shared/character';
import { normalizeVersionKey, type VersionKey } from '../../shared/version';

type EdgeIndex = {
  schemaVersion: 1;
  sourceVersion: VersionKey;
  generatedAt: string;
  characters: Array<{
    id: number;
    name: string;
    aliases: string[];
  }>;
};

type EdgeCharacterFile = {
  schemaVersion: 1;
  sourceVersion: VersionKey;
  character: CharacterRecord;
};

type EdgeDataLookupOptions = {
  requestHeaders?: Headers;
};

const FORWARDED_EDGE_DATA_HEADERS = ['authorization', 'cookie', 'x-vercel-protection-bypass'] as const;

export function requireConcreteVersion(value: unknown): VersionKey {
  const version = normalizeVersionKey(value);
  if (!version) {
    throw new Error('Invalid version');
  }
  return version;
}

export async function findEdgeCharacterByName(
  origin: string,
  versionValue: unknown,
  name: string,
  options: EdgeDataLookupOptions = {},
): Promise<CharacterRecord | null> {
  const version = requireConcreteVersion(versionValue);
  const trimmedName = name.trim();
  if (!trimmedName) return null;

  const index = await fetchEdgeIndex(origin, version, options);
  const entry = index.characters.find((item) => item.name === trimmedName || item.aliases.includes(trimmedName));
  if (!entry) return null;

  const characterFile = await fetchEdgeCharacter(origin, version, entry.id, options);
  return characterFile.character;
}

async function fetchEdgeIndex(origin: string, version: VersionKey, options: EdgeDataLookupOptions): Promise<EdgeIndex> {
  const response = await fetch(new URL(`/edge-data/${version}/index.json`, origin).toString(), {
    cache: 'force-cache',
    headers: forwardedEdgeDataHeaders(options.requestHeaders),
  });
  if (!response.ok) {
    throw new Error(`Unable to load edge index for ${version}: ${response.status}`);
  }

  const value = await response.json();
  if (!isEdgeIndex(value, version)) {
    throw new Error(`Invalid edge index for ${version}`);
  }
  return value;
}

async function fetchEdgeCharacter(origin: string, version: VersionKey, id: number, options: EdgeDataLookupOptions): Promise<EdgeCharacterFile> {
  const response = await fetch(new URL(`/edge-data/${version}/characters/${id}.json`, origin).toString(), {
    cache: 'force-cache',
    headers: forwardedEdgeDataHeaders(options.requestHeaders),
  });
  if (!response.ok) {
    throw new Error(`Unable to load edge character ${id} for ${version}: ${response.status}`);
  }

  const value = (await response.json()) as EdgeCharacterFile;
  if (value.schemaVersion !== 1 || value.sourceVersion !== version || value.character?.id !== id) {
    throw new Error(`Invalid edge character ${id} for ${version}`);
  }
  return value;
}

function forwardedEdgeDataHeaders(requestHeaders: Headers | undefined): Headers | undefined {
  if (!requestHeaders) return undefined;
  const headers = new Headers();
  let hasForwardedHeader = false;

  for (const name of FORWARDED_EDGE_DATA_HEADERS) {
    const value = requestHeaders.get(name);
    if (value) {
      headers.set(name, value);
      hasForwardedHeader = true;
    }
  }

  return hasForwardedHeader ? headers : undefined;
}

function isEdgeIndex(value: unknown, version: VersionKey): value is EdgeIndex {
  if (!value || typeof value !== 'object') return false;
  const index = value as Partial<EdgeIndex>;
  return (
    index.schemaVersion === 1 &&
    index.sourceVersion === version &&
    typeof index.generatedAt === 'string' &&
    Array.isArray(index.characters) &&
    index.characters.every(isEdgeIndexEntry)
  );
}

function isEdgeIndexEntry(value: unknown): value is EdgeIndex['characters'][number] {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Partial<EdgeIndex['characters'][number]>;
  return (
    Number.isSafeInteger(entry.id) &&
    typeof entry.name === 'string' &&
    Array.isArray(entry.aliases) &&
    entry.aliases.every((alias) => typeof alias === 'string')
  );
}
