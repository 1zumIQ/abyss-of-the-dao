import type { VersionKey } from '../config/versions';
import type { CharacterRecord } from '../domain/character';
import {
  datasetCharacterLoaders,
  datasetIndexLoaders,
  type DatasetCharacterFile,
  type DatasetIndex,
} from '../gen/datasets/manifest';

export async function loadModalCharacterByName(version: VersionKey, name: string): Promise<CharacterRecord | null> {
  const trimmedName = name.trim();
  if (!trimmedName) return null;

  const index = await datasetIndexLoaders[version]();
  if (!isDatasetIndex(index, version)) {
    throw new Error(`Invalid modal dataset index for ${version}`);
  }

  const entry = index.characters.find((item) => item.name === trimmedName || item.aliases.includes(trimmedName));
  if (!entry) return null;

  const loader = datasetCharacterLoaders[version][entry.id];
  if (!loader) return null;

  const file = await loader();
  if (!isDatasetCharacterFile(file, version, entry.id)) {
    throw new Error(`Invalid modal dataset character ${entry.id} for ${version}`);
  }

  return file.character;
}

function isDatasetIndex(value: unknown, version: VersionKey): value is DatasetIndex {
  if (!value || typeof value !== 'object') return false;
  const index = value as Partial<DatasetIndex>;
  return (
    index.schemaVersion === 1 &&
    index.sourceVersion === version &&
    Array.isArray(index.characters) &&
    index.characters.every((entry) => (
      Number.isSafeInteger(entry.id) &&
      typeof entry.name === 'string' &&
      Array.isArray(entry.aliases) &&
      entry.aliases.every((alias) => typeof alias === 'string')
    ))
  );
}

function isDatasetCharacterFile(value: unknown, version: VersionKey, id: number): value is DatasetCharacterFile {
  if (!value || typeof value !== 'object') return false;
  const file = value as Partial<DatasetCharacterFile>;
  return file.schemaVersion === 1 && file.sourceVersion === version && file.character?.id === id;
}
