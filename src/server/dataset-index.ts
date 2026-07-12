import 'server-only';

import { normalizeVersionKey, type VersionKey } from '../config/versions';
import { REALM_TIERS } from '../domain/character';
import {
  DATASET_INDEX_SCHEMA_VERSION,
  type DatasetIndex,
} from '../domain/datasetIndex';
import { datasetIndexLoaders } from '../gen/datasets/index-manifest';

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

export function isDatasetIndex(value: unknown, version: VersionKey): value is DatasetIndex {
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

export function requireConcreteVersion(value: unknown): VersionKey {
  const version = normalizeVersionKey(value);
  if (!version) throw new Error('Invalid version');
  return version;
}

export async function loadDatasetIndex(version: VersionKey): Promise<DatasetIndex> {
  const value: unknown = await datasetIndexLoaders[version]();
  if (!isDatasetIndex(value, version)) {
    throw new Error(`Invalid dataset index for ${version}`);
  }
  return value;
}
