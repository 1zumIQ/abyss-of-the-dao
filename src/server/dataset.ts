import { normalizeVersionKey, type VersionKey } from '../config/versions';
import {
  datasetCharacterLoaders,
  datasetIndexLoaders,
  type DatasetCharacterFile,
  type DatasetIndex,
} from '../gen/datasets/manifest';
import type { CharacterRecord } from '../domain/character';

export function requireConcreteVersion(value: unknown): VersionKey {
  const version = normalizeVersionKey(value);
  if (!version) {
    throw new Error('Invalid version');
  }
  return version;
}

export async function findDatasetCharacterByName(
  versionValue: unknown,
  name: string,
): Promise<CharacterRecord | null> {
  const version = requireConcreteVersion(versionValue);
  const trimmedName = name.trim();
  if (!trimmedName) return null;

  const index = await loadDatasetIndex(version);
  const entry = index.characters.find((item) => item.name === trimmedName || item.aliases.includes(trimmedName));
  if (!entry) return null;

  const characterFile = await loadDatasetCharacter(version, entry.id);
  return characterFile.character;
}

export async function loadDatasetIndex(version: VersionKey): Promise<DatasetIndex> {
  const value = await datasetIndexLoaders[version]();
  if (!isDatasetIndex(value, version)) {
    throw new Error(`Invalid dataset index for ${version}`);
  }
  return value;
}

export async function loadDatasetCharacter(version: VersionKey, id: number): Promise<DatasetCharacterFile> {
  const loader = datasetCharacterLoaders[version][id];
  if (!loader) {
    throw new Error(`Missing dataset character ${id} for ${version}`);
  }

  const value = await loader();
  if (value.schemaVersion !== 1 || value.sourceVersion !== version || value.character?.id !== id) {
    throw new Error(`Invalid dataset character ${id} for ${version}`);
  }
  return value;
}

function isDatasetIndex(value: unknown, version: VersionKey): value is DatasetIndex {
  if (!value || typeof value !== 'object') return false;
  const index = value as Partial<DatasetIndex>;
  return (
    index.schemaVersion === 1 &&
    index.sourceVersion === version &&
    typeof index.generatedAt === 'string' &&
    Boolean(index.stats) &&
    typeof index.stats?.characterCount === 'number' &&
    Array.isArray(index.characters) &&
    index.characters.every(isDatasetIndexEntry)
  );
}

function isDatasetIndexEntry(value: unknown): value is DatasetIndex['characters'][number] {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Partial<DatasetIndex['characters'][number]>;
  return (
    Number.isSafeInteger(entry.id) &&
    typeof entry.name === 'string' &&
    Array.isArray(entry.aliases) &&
    entry.aliases.every((alias) => typeof alias === 'string')
  );
}
