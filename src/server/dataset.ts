import { normalizeVersionKey, type VersionKey } from '../config/versions';
import {
  datasetCharacterLoaders,
  datasetFortuneIndexLoaders,
  datasetIndexLoaders,
  datasetLoreIndexLoaders,
  datasetLoreLoaders,
  type DatasetCharacterFile,
  type DatasetFortuneIndex,
  type DatasetIndex,
  type DatasetLoreFile,
  type DatasetLoreIndex,
} from '../gen/datasets/manifest';
import { REALM_TIERS, type CharacterRecord } from '../domain/character';
import { FORTUNE_CATEGORIES } from '../domain/fortune';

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
    entry.aliases.every((alias) => typeof alias === 'string') &&
    REALM_TIERS.includes(entry.realmTier as (typeof REALM_TIERS)[number])
  );
}

export async function loadLoreIndex(version: VersionKey): Promise<DatasetLoreIndex> {
  const value = await datasetLoreIndexLoaders[version]();
  if (!isLoreIndex(value, version)) {
    throw new Error(`Invalid lore index for ${version}`);
  }
  return value;
}

export async function loadLoreEntry(version: VersionKey, id: number): Promise<DatasetLoreFile> {
  const loader = datasetLoreLoaders[version][id];
  if (!loader) {
    throw new Error(`Missing lore entry ${id} for ${version}`);
  }

  const value = await loader();
  if (value.schemaVersion !== 1 || value.sourceVersion !== version || value.entry?.id !== id) {
    throw new Error(`Invalid lore entry ${id} for ${version}`);
  }
  return value;
}

export async function loadFortuneIndex(version: VersionKey): Promise<DatasetFortuneIndex> {
  const value = await datasetFortuneIndexLoaders[version]();
  if (!isFortuneIndex(value, version)) {
    throw new Error(`Invalid fortune index for ${version}`);
  }
  return value;
}

function isLoreIndex(value: unknown, version: VersionKey): value is DatasetLoreIndex {
  if (!value || typeof value !== 'object') return false;
  const index = value as Partial<DatasetLoreIndex>;
  return (
    index.schemaVersion === 1 &&
    index.sourceVersion === version &&
    typeof index.generatedAt === 'string' &&
    Boolean(index.stats) &&
    typeof index.stats?.loreCount === 'number' &&
    Array.isArray(index.entries) &&
    index.entries.every(isLoreIndexEntry)
  );
}

function isLoreIndexEntry(value: unknown): value is DatasetLoreIndex['entries'][number] {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Partial<DatasetLoreIndex['entries'][number]>;
  return (
    Number.isSafeInteger(entry.id) &&
    typeof entry.category === 'string' &&
    typeof entry.title === 'string' &&
    Array.isArray(entry.keys) &&
    entry.keys.every((key) => typeof key === 'string') &&
    typeof entry.searchText === 'string'
  );
}

function isFortuneIndex(value: unknown, version: VersionKey): value is DatasetFortuneIndex {
  if (!value || typeof value !== 'object') return false;
  const index = value as Partial<DatasetFortuneIndex>;
  return (
    index.schemaVersion === 1 &&
    index.sourceVersion === version &&
    typeof index.generatedAt === 'string' &&
    Boolean(index.stats) &&
    typeof index.stats?.fortuneCount === 'number' &&
    Boolean(index.stats?.byCategory) &&
    Array.isArray(index.categories) &&
    Array.isArray(index.fortunes) &&
    index.categories.every(isFortuneCategorySummary) &&
    index.fortunes.every(isFortuneRecord)
  );
}

function isFortuneCategorySummary(value: unknown): value is DatasetFortuneIndex['categories'][number] {
  if (!value || typeof value !== 'object') return false;
  const category = value as Partial<DatasetFortuneIndex['categories'][number]>;
  return (
    isFortuneCategoryId(category.id) &&
    typeof category.label === 'string' &&
    Number.isSafeInteger(category.count)
  );
}

function isFortuneRecord(value: unknown): value is DatasetFortuneIndex['fortunes'][number] {
  if (!value || typeof value !== 'object') return false;
  const fortune = value as Partial<DatasetFortuneIndex['fortunes'][number]>;
  return (
    Number.isSafeInteger(fortune.id) &&
    isFortuneCategoryId(fortune.category) &&
    typeof fortune.categoryLabel === 'string' &&
    typeof fortune.sourcePool === 'string' &&
    typeof fortune.name === 'string' &&
    typeof fortune.description === 'string'
  );
}

function isFortuneCategoryId(value: unknown): value is DatasetFortuneIndex['categories'][number]['id'] {
  return typeof value === 'string' && FORTUNE_CATEGORIES.some((category) => category.id === value);
}
