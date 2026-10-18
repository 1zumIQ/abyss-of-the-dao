import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
  REGISTERED_VERSION_KEYS,
  type ConcreteVersionKey,
} from '@daoyuan/catalog/versioning';
import { LORE_CATEGORIES, type LoreCategory } from '@daoyuan/catalog/lore/domain';
import { catalogDataPackageRoot, catalogDataPath } from '@daoyuan/catalog-data/paths';

export type EntryBucket = 'character' | 'excluded' | `lore:${LoreCategory}`;
export type ImageDiscovery = 'legacy' | 'portraits-json';

const LORE_CATEGORY_SET = new Set<string>(LORE_CATEGORIES);
const VALID_BUCKETS = new Set<string>(['character', 'excluded']);
const IMAGE_DISCOVERY_VALUES = new Set<ImageDiscovery>(['legacy', 'portraits-json']);
const SCHEMA_VERSION = 2;
const VERSION_BUCKET_KEYS = new Set<string>(REGISTERED_VERSION_KEYS);
const DEFAULT_EXTRACTION_SETTING_PATH = catalogDataPath('data', 'catalog', 'extraction-settings.json');

export interface CompiledMatch {
  any: readonly RegExp[];
  none: readonly RegExp[];
}

export interface CompiledClassificationRule {
  bucket: EntryBucket;
  match: CompiledMatch;
}

export interface CompiledExtractionConfig {
  categories: {
    character: true;
    excluded: true;
    lore: readonly LoreCategory[];
  };
  classification: readonly CompiledClassificationRule[];
  titleDerivation: {
    lore: readonly RegExp[];
  };
  characterExtraction: Record<string, unknown>;
  imageDiscovery: ImageDiscovery;
}

interface RawMatch {
  any?: readonly string[];
  none?: readonly string[];
}

interface RawClassificationRule {
  bucket: string;
  match?: RawMatch;
}

interface RawTitleDerivation {
  lore?: readonly string[];
}

interface RawCategoryMarker {
  label?: string;
}

interface RawCategories {
  character?: true | RawCategoryMarker;
  excluded?: true | RawCategoryMarker;
  lore?: readonly string[];
}

interface RawExtractionBucket {
  categories?: RawCategories;
  classification?: readonly RawClassificationRule[];
  titleDerivation?: RawTitleDerivation;
  characterExtraction?: Record<string, unknown>;
  imageDiscovery?: string;
}

interface RawExtractionSetting {
  $schema?: number;
  $all?: RawExtractionBucket;
  [version: string]: unknown;
}

function normalizeInlineText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function assertStringArray(value: unknown, label: string): readonly string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
    throw new Error(`${label} must be an array of strings`);
  }
  return value as string[];
}

function assertString(value: unknown, label: string): string {
  if (typeof value !== 'string') {
    throw new Error(`${label} must be a string`);
  }
  return value;
}

function compilePattern(patternStr: string, label: string): RegExp {
  try {
    return new RegExp(patternStr);
  } catch {
    throw new Error(`${label} has invalid regex: ${patternStr}`);
  }
}

function compileMatch(raw: RawMatch | undefined, label: string): CompiledMatch {
  if (!raw || !isPlainObject(raw)) {
    throw new Error(`${label} must be an object`);
  }

  const anyRaw = raw.any;
  const noneRaw = raw.none;

  if (anyRaw === undefined && noneRaw === undefined) {
    throw new Error(`${label} must define at least one of "any" or "none"`);
  }

  const any = anyRaw === undefined ? [] : assertStringArray(anyRaw, `${label}.any`).map((p, i) => compilePattern(p, `${label}.any[${i}]`));
  const none = noneRaw === undefined ? [] : assertStringArray(noneRaw, `${label}.none`).map((p, i) => compilePattern(p, `${label}.none[${i}]`));

  return { any, none };
}

function parseBucket(raw: unknown, label: string): EntryBucket {
  const bucket = assertString(raw, label);
  if (VALID_BUCKETS.has(bucket)) return bucket as 'character' | 'excluded';

  if (bucket.startsWith('lore:')) {
    const category = bucket.slice('lore:'.length);
    if (!LORE_CATEGORY_SET.has(category)) {
      throw new Error(`${label} references unknown lore category: ${category}`);
    }
    return bucket as `lore:${LoreCategory}`;
  }

  throw new Error(`${label} has invalid bucket: ${bucket}`);
}

function compileClassificationRules(raw: readonly RawClassificationRule[] | undefined, label: string): readonly CompiledClassificationRule[] {
  if (!Array.isArray(raw)) {
    throw new Error(`${label} must be an array of rules`);
  }

  return raw.map((item, i) => {
    if (!isPlainObject(item)) {
      throw new Error(`${label}[${i}] must be an object`);
    }
    return {
      bucket: parseBucket(item.bucket, `${label}[${i}].bucket`),
      match: compileMatch(item.match as RawMatch | undefined, `${label}[${i}].match`),
    };
  });
}

function compileTitleDerivation(raw: RawTitleDerivation | undefined, label: string): { lore: readonly RegExp[] } {
  if (!raw || !isPlainObject(raw)) {
    throw new Error(`${label} must be an object`);
  }
  const loreRaw = raw.lore;
  if (loreRaw === undefined) {
    return { lore: [] };
  }
  const lore = assertStringArray(loreRaw, `${label}.lore`).map((p, i) => compilePattern(p, `${label}.lore[${i}]`));
  return { lore };
}

function parseLoreCategories(raw: unknown, label: string): readonly LoreCategory[] {
  const categories = assertStringArray(raw, label);
  for (const category of categories) {
    if (!LORE_CATEGORY_SET.has(category)) {
      throw new Error(`${label} contains unknown lore category: ${category}`);
    }
  }
  const seen = new Set<string>();
  for (const category of categories) {
    if (seen.has(category)) {
      throw new Error(`${label} contains duplicate lore category: ${category}`);
    }
    seen.add(category);
  }
  return categories as readonly LoreCategory[];
}

function compileBucket(raw: RawExtractionBucket, label: string): CompiledExtractionConfig {
  if (!raw) {
    throw new Error(`${label} must be an object`);
  }

  const categoriesRaw = raw.categories;
  if (!categoriesRaw || !isPlainObject(categoriesRaw)) {
    throw new Error(`${label}.categories must be an object`);
  }
  const categories = categoriesRaw;
  const imageDiscovery = raw.imageDiscovery;

  if (!categories.character || !categories.excluded) {
    throw new Error(`${label}.categories must define both "character" and "excluded"`);
  }
  if (!IMAGE_DISCOVERY_VALUES.has(imageDiscovery as ImageDiscovery)) {
    throw new Error(`${label}.imageDiscovery must be legacy or portraits-json`);
  }

  return {
    categories: {
      character: true,
      excluded: true,
      lore: parseLoreCategories(categories.lore, `${label}.categories.lore`),
    },
    classification: compileClassificationRules(raw.classification, `${label}.classification`),
    titleDerivation: compileTitleDerivation(raw.titleDerivation, `${label}.titleDerivation`),
    characterExtraction: isPlainObject(raw.characterExtraction) ? raw.characterExtraction : {},
    imageDiscovery: imageDiscovery as ImageDiscovery,
  };
}

function deepMergeRecords(
  base: Record<string, unknown>,
  override: Record<string, unknown>,
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(override)) {
    const baseValue = base[key];
    if (isPlainObject(baseValue) && isPlainObject(value)) {
      merged[key] = deepMergeRecords(baseValue, value);
    } else {
      merged[key] = value;
    }
  }
  return merged;
}

function resolveExtractionConfigUnchecked(
  raw: unknown,
  version: ConcreteVersionKey,
  label = 'extraction-settings.json',
): CompiledExtractionConfig {
  if (!isPlainObject(raw)) {
    throw new Error(`${label} must be an object`);
  }

  const setting = raw as RawExtractionSetting;

  if (setting.$schema !== SCHEMA_VERSION) {
    throw new Error(`${label}.$schema must be ${SCHEMA_VERSION}`);
  }

  if ('latest' in setting) {
    throw new Error(`${label}.latest is not supported; use ${REGISTERED_VERSION_KEYS.join(', ')} or $all`);
  }

  const all = setting.$all;
  if (!all || !isPlainObject(all)) {
    throw new Error(`${label}.$all must be an object`);
  }

  for (const key of Object.keys(setting)) {
    if (key === '$schema' || key === '$all') continue;
    if (!VERSION_BUCKET_KEYS.has(key)) {
      throw new Error(`${label}.${key} is not a valid version bucket; use ${REGISTERED_VERSION_KEYS.join(', ')}`);
    }
  }

  const versionOverride = setting[version];
  const merged = versionOverride && isPlainObject(versionOverride)
    ? deepMergeRecords(all, versionOverride)
    : all;

  return compileBucket(merged as RawExtractionBucket, label);
}

export function resolveExtractionConfig(
  raw: unknown,
  version: ConcreteVersionKey,
  label = 'extraction-settings.json',
): CompiledExtractionConfig {
  let parseError: unknown;
  const parsed = z.unknown().transform((value, context) => {
    try {
      return resolveExtractionConfigUnchecked(value, version, label);
    } catch (error) {
      parseError = error;
      context.addIssue({
        code: 'custom',
        message: error instanceof Error ? error.message : `${label} is invalid`,
      });
      return z.NEVER;
    }
  }).safeParse(raw);
  if (parsed.success) return parsed.data;
  if (parseError instanceof Error) throw parseError;
  throw parsed.error;
}

export function loadExtractionConfig(
  version: ConcreteVersionKey,
  jsonPath: string = DEFAULT_EXTRACTION_SETTING_PATH,
): CompiledExtractionConfig {
  const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf8')) as unknown;
  return resolveExtractionConfig(raw, version, path.relative(catalogDataPackageRoot, jsonPath));
}

export function classifyEntry(comment: string, config: CompiledExtractionConfig): EntryBucket {
  const normalized = normalizeInlineText(comment);
  if (!normalized) return 'excluded';

  for (const rule of config.classification) {
    const { any, none } = rule.match;
    const anyMatch = any.length === 0 || any.some((pattern) => pattern.test(normalized));
    if (!anyMatch) continue;
    const noneMatch = none.some((pattern) => pattern.test(normalized));
    if (noneMatch) continue;
    return rule.bucket;
  }

  return 'excluded';
}

export function loreCategoryFromBucket(bucket: EntryBucket): LoreCategory | null {
  if (bucket.startsWith('lore:')) {
    return bucket.slice('lore:'.length) as LoreCategory;
  }
  return null;
}

export function deriveLoreTitleFromConfig(comment: string, config: CompiledExtractionConfig): string {
  const normalized = normalizeInlineText(comment);
  let stripped = normalized;
  for (const pattern of config.titleDerivation.lore) {
    stripped = stripped.replace(pattern, '');
  }
  stripped = stripped.trim();
  return stripped || normalized;
}
