import 'server-only';

import rawCatalogChangelog from '../../generated/catalog/changelog.json';
import {
  APPLAUSE_FEATURED_TOP_DATASET_FINGERPRINT,
  datasetIndexLoaders,
} from '../../generated/catalog/index-manifest';
import {
  datasetCharacterLoaders,
  datasetFortuneIndexLoaders,
  datasetLoreIndexLoaders,
  datasetLoreLoaders,
} from '../../generated/catalog/manifest';
import {
  REALM_TIERS,
  type CharacterRecord,
} from '@daoyuan/catalog/character/domain';
import {
  FORTUNE_CATEGORIES,
  type FortuneData,
} from '@daoyuan/catalog/fortune/domain';
import type {
  LoreCategory,
  LoreData,
  LoreRecord,
} from '@daoyuan/catalog/lore/domain';
import {
  normalizeRegisteredVersionKey,
  isRegisteredVersionKey,
  type ConcreteVersionKey,
} from '@daoyuan/catalog/versioning';

export const DATASET_INDEX_SCHEMA_VERSION = 2 as const;

export type DatasetIndex = {
  schemaVersion: typeof DATASET_INDEX_SCHEMA_VERSION;
  sourceVersion: ConcreteVersionKey;
  generatedAt: string;
  stats: {
    sourceEntries: number;
    characterCount: number;
    imageCount: number;
    excludedEntries: number;
    namelessCount: number;
    missingGenderCount: number;
    missingRealmCount: number;
    missingImageCount: number;
    femalePortraitVariantCount?: number;
  };
  characters: Array<Pick<CharacterRecord, 'id' | 'name' | 'aliases' | 'realmTier'>>;
};

export type DatasetCharacterFile = {
  schemaVersion: 1;
  sourceVersion: ConcreteVersionKey;
  character: CharacterRecord;
};

export type DatasetLoreIndex = {
  schemaVersion: 1;
  sourceVersion: ConcreteVersionKey;
  generatedAt: string;
  stats: LoreData['stats'];
  entries: Array<{
    id: number;
    category: LoreCategory;
    title: string;
    keys: string[];
    searchText: string;
  }>;
};

export type DatasetLoreFile = {
  schemaVersion: 1;
  sourceVersion: ConcreteVersionKey;
  entry: LoreRecord;
};

export type DatasetFortuneIndex = FortuneData;

export type CatalogChangelogArtifactEntry = {
  version: ConcreteVersionKey;
  label: string;
  added: unknown[];
  removed: unknown[];
  updated: unknown[];
};

/**
 * Hash of Catalog fields used to invalidate data-derived ranking snapshots.
 * The generated manifest stays private to this server boundary.
 */
export const CATALOG_DATASET_FINGERPRINT = APPLAUSE_FEATURED_TOP_DATASET_FINGERPRINT;

export function loadCatalogChangelog(): readonly CatalogChangelogArtifactEntry[] {
  const value: unknown = rawCatalogChangelog;
  if (!Array.isArray(value) || !value.every(isCatalogChangelogEntry)) {
    throw new Error('Invalid generated Catalog changelog');
  }
  return value;
}

const DATASET_INDEX_KEYS = [
  'schemaVersion',
  'sourceVersion',
  'generatedAt',
  'stats',
  'characters',
] as const;
const DATASET_INDEX_ENTRY_KEYS = ['id', 'name', 'aliases', 'realmTier'] as const;
const DATASET_INDEX_REQUIRED_STAT_KEYS = [
  'sourceEntries',
  'characterCount',
  'imageCount',
  'excludedEntries',
  'namelessCount',
  'missingGenderCount',
  'missingRealmCount',
  'missingImageCount',
] as const;
const DATASET_INDEX_OPTIONAL_STAT_KEYS = ['femalePortraitVariantCount'] as const;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isCatalogChangelogEntry(value: unknown): value is CatalogChangelogArtifactEntry {
  if (!isPlainObject(value)) return false;
  return (
    isRegisteredVersionKey(value.version)
    && typeof value.label === 'string'
    && Array.isArray(value.added)
    && Array.isArray(value.removed)
    && Array.isArray(value.updated)
  );
}

function hasExactKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const actual = Object.keys(value);
  return actual.length === expected.length && actual.every((key) => expected.includes(key));
}

function isNonNegativeSafeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

function isCanonicalIsoTimestamp(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString() === value;
}

function isDatasetIndexStats(value: unknown): value is DatasetIndex['stats'] {
  if (!isPlainObject(value)) return false;
  const keys = Object.keys(value);
  const allowedKeys = [
    ...DATASET_INDEX_REQUIRED_STAT_KEYS,
    ...DATASET_INDEX_OPTIONAL_STAT_KEYS,
  ];
  if (
    !DATASET_INDEX_REQUIRED_STAT_KEYS.every((key) => keys.includes(key))
    || keys.some((key) => !allowedKeys.includes(key as (typeof allowedKeys)[number]))
  ) return false;
  return keys.every((key) => isNonNegativeSafeInteger(value[key]));
}

function isDatasetIndexEntry(value: unknown): value is DatasetIndex['characters'][number] {
  if (!isPlainObject(value) || !hasExactKeys(value, DATASET_INDEX_ENTRY_KEYS)) return false;
  return (
    Number.isSafeInteger(value.id)
    && (value.id as number) > 0
    && typeof value.name === 'string'
    && value.name.length > 0
    && Array.isArray(value.aliases)
    && value.aliases.every((alias) => typeof alias === 'string')
    && REALM_TIERS.includes(value.realmTier as (typeof REALM_TIERS)[number])
  );
}

export function isDatasetIndex(value: unknown, version: ConcreteVersionKey): value is DatasetIndex {
  if (!isPlainObject(value) || !hasExactKeys(value, DATASET_INDEX_KEYS)) return false;
  if (
    value.schemaVersion !== DATASET_INDEX_SCHEMA_VERSION
    || value.sourceVersion !== version
    || !isCanonicalIsoTimestamp(value.generatedAt)
    || !isDatasetIndexStats(value.stats)
    || !Array.isArray(value.characters)
    || value.stats.characterCount !== value.characters.length
  ) return false;

  let previousId = 0;
  for (const entry of value.characters) {
    if (!isDatasetIndexEntry(entry) || entry.id <= previousId) return false;
    previousId = entry.id;
  }
  return true;
}

export function requireConcreteVersion(value: unknown): ConcreteVersionKey {
  const version = normalizeRegisteredVersionKey(value);
  if (!version) throw new Error('Invalid version');
  return version;
}

export async function loadDatasetIndex(version: ConcreteVersionKey): Promise<DatasetIndex> {
  const loader = datasetIndexLoaders[version];
  const value: unknown = await loader();
  if (!isDatasetIndex(value, version)) {
    throw new Error(`Invalid dataset index for ${version}`);
  }
  return value;
}

export async function loadDatasetCharacter(
  version: ConcreteVersionKey,
  id: number,
): Promise<DatasetCharacterFile> {
  const loader = datasetCharacterLoaders[version]?.[id];
  if (!loader) throw new Error(`Missing dataset character ${id} for ${version}`);

  const value: unknown = await loader();
  if (!isPlainObject(value) || value.schemaVersion !== 1 || value.sourceVersion !== version) {
    throw new Error(`Invalid dataset character ${id} for ${version}`);
  }
  const character = value.character;
  if (!isPlainObject(character) || character.id !== id) {
    throw new Error(`Invalid dataset character ${id} for ${version}`);
  }
  return value as DatasetCharacterFile;
}

export async function loadLoreIndex(version: ConcreteVersionKey): Promise<DatasetLoreIndex> {
  const value: unknown = await datasetLoreIndexLoaders[version]();
  if (!isLoreIndex(value, version)) throw new Error(`Invalid lore index for ${version}`);
  return value;
}

export async function loadLoreEntry(
  version: ConcreteVersionKey,
  id: number,
): Promise<DatasetLoreFile> {
  const loader = datasetLoreLoaders[version]?.[id];
  if (!loader) throw new Error(`Missing lore entry ${id} for ${version}`);

  const value: unknown = await loader();
  if (!isPlainObject(value) || value.schemaVersion !== 1 || value.sourceVersion !== version) {
    throw new Error(`Invalid lore entry ${id} for ${version}`);
  }
  const entry = value.entry;
  if (!isPlainObject(entry) || entry.id !== id) {
    throw new Error(`Invalid lore entry ${id} for ${version}`);
  }
  return value as DatasetLoreFile;
}

export async function loadFortuneIndex(version: ConcreteVersionKey): Promise<DatasetFortuneIndex> {
  const value: unknown = await datasetFortuneIndexLoaders[version]();
  if (!isFortuneIndex(value, version)) throw new Error(`Invalid fortune index for ${version}`);
  return value;
}

function isLoreIndex(value: unknown, version: ConcreteVersionKey): value is DatasetLoreIndex {
  if (!isPlainObject(value)) return false;
  return (
    value.schemaVersion === 1
    && value.sourceVersion === version
    && isCanonicalIsoTimestamp(value.generatedAt)
    && isPlainObject(value.stats)
    && typeof value.stats.loreCount === 'number'
    && Array.isArray(value.entries)
    && value.entries.every(isLoreIndexEntry)
  );
}

function isLoreIndexEntry(value: unknown): value is DatasetLoreIndex['entries'][number] {
  if (!isPlainObject(value)) return false;
  return (
    Number.isSafeInteger(value.id)
    && typeof value.category === 'string'
    && typeof value.title === 'string'
    && Array.isArray(value.keys)
    && value.keys.every((key) => typeof key === 'string')
    && typeof value.searchText === 'string'
  );
}

function isFortuneIndex(value: unknown, version: ConcreteVersionKey): value is DatasetFortuneIndex {
  if (!isPlainObject(value)) return false;
  return (
    value.schemaVersion === 1
    && value.sourceVersion === version
    && isCanonicalIsoTimestamp(value.generatedAt)
    && isPlainObject(value.stats)
    && typeof value.stats.fortuneCount === 'number'
    && isPlainObject(value.stats.byCategory)
    && Array.isArray(value.categories)
    && value.categories.every(isFortuneCategorySummary)
    && Array.isArray(value.fortunes)
    && value.fortunes.every(isFortuneRecord)
  );
}

function isFortuneCategorySummary(value: unknown): value is DatasetFortuneIndex['categories'][number] {
  if (!isPlainObject(value)) return false;
  return (
    isFortuneCategoryId(value.id)
    && typeof value.label === 'string'
    && Number.isSafeInteger(value.count)
  );
}

function isFortuneRecord(value: unknown): value is DatasetFortuneIndex['fortunes'][number] {
  if (!isPlainObject(value)) return false;
  return (
    Number.isSafeInteger(value.id)
    && isFortuneCategoryId(value.category)
    && typeof value.categoryLabel === 'string'
    && typeof value.sourcePool === 'string'
    && typeof value.name === 'string'
    && typeof value.description === 'string'
  );
}

function isFortuneCategoryId(value: unknown): value is DatasetFortuneIndex['categories'][number]['id'] {
  return typeof value === 'string'
    && FORTUNE_CATEGORIES.some((category) => category.id === value);
}
