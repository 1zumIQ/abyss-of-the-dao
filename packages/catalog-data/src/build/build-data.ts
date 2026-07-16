import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { imageSize as readImageSize } from 'image-size';
import {
  REGISTERED_VERSION_KEYS,
  PUBLISHED_VERSION_KEYS,
  getCatalogVersionCapabilities,
  getCatalogVersionRegistration,
  type ConcreteVersionKey,
  type PublishedVersionKey,
  VERSION_LABELS,
} from '@daoyuan/catalog/versioning';
import type {
  CharacterData,
  CharacterImageSize,
  CharacterPortraitAsset,
  CharacterRecord,
  PortraitVariant,
} from '@daoyuan/catalog/character/domain';
import { APPLAUSE_CHARACTERS } from '@daoyuan/catalog/applause/domain';
import type { DatasetIndex } from '@daoyuan/catalog-data/server';
import type { FortuneData } from '@daoyuan/catalog/fortune/domain';
import type { LoreData } from '@daoyuan/catalog/lore/domain';
import { buildSearchText } from '@daoyuan/catalog/search';
import {
  applySourceImageOverrides,
  buildCharacterData,
  buildLoreData,
  emptySourceImageOverrides,
  extractImageMapFromDeclaration,
  extractOptionalImageMapFromDeclaration,
  parseVersionedCharacterOverlayMap,
  resolveCharacterOverlaysForVersion,
  type CharacterOverlayMap,
  type VersionedCharacterOverlayMap,
} from './data-cleaner';
import {
  loadExtractionConfig,
} from './extraction-config';
import { buildFortuneData } from './fortune-extractor';
import {
  readImageAssetManifest,
  type ImageAssetManifest,
  type ImageAssetManifestEntry,
} from '../images/sync-r2-images';
import {
  buildPublicApplauseCharacterRegistry,
  validateApplauseCharacterRegistry,
} from '../applause/applause-character-registry';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const monorepoRoot = path.resolve(packageRoot, '../..');
const outputRoot = process.env.DATASET_OUTPUT_ROOT
  ? path.resolve(process.env.DATASET_OUTPUT_ROOT)
  : packageRoot;
const DATASET_INDEX_SCHEMA_VERSION = 2 as const;
const manualOverlayPath = path.join(packageRoot, 'data/catalog/character-overrides.json');
const imageAssetManifestPath = path.join(packageRoot, 'data/catalog/image-assets.json');
const extractionSettingPath = path.join(packageRoot, 'data/catalog/extraction-settings.json');
const IMAGE_SIZE_FETCH_CONCURRENCY = 24;
const IMAGE_SIZE_RANGE_HEADER = 'bytes=0-65535';
type ImageMap = Record<string, string>;
type ImageMapsByVersion = Record<ConcreteVersionKey, ImageMap>;
type PortraitVariantImageMapsByVersion = Partial<Record<'female', ImageMapsByVersion>>;

export function getSourcePathForVersion(version: ConcreteVersionKey): string {
  const { sourceFile } = getCatalogVersionRegistration(version);
  return path.join(packageRoot, 'data', 'catalog', 'versions', version, sourceFile);
}

export function getDatasetManifestOutputPath(): string {
  return path.join(outputRoot, 'generated', 'catalog', 'manifest.ts');
}

export function getDatasetIndexManifestOutputPath(): string {
  return path.join(outputRoot, 'generated', 'catalog', 'index-manifest.ts');
}

export function getDatasetIndexOutputPathForVersion(version: ConcreteVersionKey): string {
  return path.join(outputRoot, 'generated', 'catalog', version, 'index.json');
}

export function getDatasetCharacterOutputPathForVersion(version: ConcreteVersionKey, id: number): string {
  return path.join(outputRoot, 'generated', 'catalog', version, 'characters', `${id}.json`);
}

export function getDatasetLoreIndexOutputPathForVersion(version: ConcreteVersionKey): string {
  return path.join(outputRoot, 'generated', 'catalog', version, 'lore', 'index.json');
}

export function getDatasetLoreOutputPathForVersion(version: ConcreteVersionKey, id: number): string {
  return path.join(outputRoot, 'generated', 'catalog', version, 'lore', `${id}.json`);
}

export function getDatasetFortuneOutputPathForVersion(version: ConcreteVersionKey): string {
  return path.join(outputRoot, 'generated', 'catalog', version, 'fortunes', 'index.json');
}

export function getApplauseCharacterRegistryOutputPath(): string {
  return path.join(outputRoot, 'generated', 'public', 'applause-character-registry.json');
}

export function imageMapsForVersion(
  version: ConcreteVersionKey,
  mvuImages: ImageMapsByVersion,
): ImageMapsByVersion {
  return Object.fromEntries(REGISTERED_VERSION_KEYS.map((key) => (
    [key, key === version ? mvuImages[key] : {}]
  ))) as ImageMapsByVersion;
}

function supportsPortraitVariantsForVersion(version: ConcreteVersionKey): boolean {
  return getCatalogVersionCapabilities(version).portraitVariants;
}

function emptyImageMapsByVersion(): ImageMapsByVersion {
  return Object.fromEntries(REGISTERED_VERSION_KEYS.map((version) => [version, {}])) as ImageMapsByVersion;
}

function portraitVariantImageMapsForVersion(
  version: ConcreteVersionKey,
  sourceMaps: PortraitVariantImageMapsByVersion,
): PortraitVariantImageMapsByVersion {
  if (!supportsPortraitVariantsForVersion(version)) return {};
  return {
    female: sourceMaps.female ? imageMapsForVersion(version, sourceMaps.female) : emptyImageMapsByVersion(),
  };
}

export function scopeOverlayImagesToVersion(overlays: CharacterOverlayMap, version: ConcreteVersionKey): CharacterOverlayMap {
  const scoped: CharacterOverlayMap = {};

  for (const [name, overlay] of Object.entries(overlays)) {
    if (!overlay.images) {
      scoped[name] = overlay;
      continue;
    }

    const { images, ...rest } = overlay;
    scoped[name] = Object.hasOwn(images, version) ? { ...rest, images: { [version]: images[version] ?? '' } } : rest;
  }

  return scoped;
}

function readJson(pathname: string): unknown {
  return JSON.parse(fs.readFileSync(pathname, 'utf8')) as unknown;
}

type RegexScript = {
  scriptName?: unknown;
  replaceString?: unknown;
};

type VersionedSourceJson = {
  data?: {
    extensions?: {
      regex_scripts?: RegexScript[];
    };
  };
};

function getMvuStatusScript(source: unknown): string {
  const scripts = (source as VersionedSourceJson).data?.extensions?.regex_scripts;
  if (!Array.isArray(scripts)) {
    throw new Error('Missing data.extensions.regex_scripts');
  }

  const script = scripts.find((item) => item.scriptName === 'MVU状态栏');
  if (typeof script?.replaceString !== 'string') {
    throw new Error('Missing enabled MVU状态栏 replaceString');
  }

  return script.replaceString;
}

export function selectLatestIsoTimestamp(timestamps: string[]): Date {
  if (timestamps.length === 0) {
    throw new Error('At least one timestamp is required');
  }

  const timestampMs = timestamps.map((timestamp) => {
    const parsed = Date.parse(timestamp);
    if (!Number.isFinite(parsed)) {
      throw new Error(`Invalid timestamp: ${timestamp}`);
    }

    return parsed;
  });

  return new Date(Math.max(...timestampMs));
}

function getSourceDateEpochTimestamp(): Date | undefined {
  const sourceDateEpoch = process.env.SOURCE_DATE_EPOCH;
  if (!sourceDateEpoch) {
    return undefined;
  }

  if (!/^\d+$/.test(sourceDateEpoch)) {
    throw new Error('SOURCE_DATE_EPOCH must be a non-negative integer epoch timestamp');
  }

  return new Date(Number(sourceDateEpoch) * 1000);
}

function getGitCommitTimestampForSourceFile(pathname: string): string | undefined {
  for (const relativePath of gitRelativePathCandidates(pathname)) {
    try {
      const timestamp = execFileSync(
        'git',
        ['-C', monorepoRoot, 'log', '-1', '--format=%cI', '--', relativePath],
        {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
        },
      ).trim();
      if (timestamp) return timestamp;
    } catch {
      // Try the pre-monorepo source path while the migration is uncommitted.
    }
  }
  return undefined;
}

function isGitTrackedSourceFile(pathname: string): boolean {
  for (const relativePath of gitRelativePathCandidates(pathname)) {
    try {
      execFileSync('git', ['-C', monorepoRoot, 'ls-files', '--error-unmatch', relativePath], {
        stdio: ['ignore', 'ignore', 'ignore'],
      });
      return true;
    } catch {
      // Try the next candidate.
    }
  }
  return false;
}

function gitRelativePathCandidates(pathname: string): string[] {
  const current = path.relative(monorepoRoot, pathname).replaceAll(path.sep, '/');
  const migratedDataPrefix = 'packages/catalog-data/data/';
  if (!current.startsWith(migratedDataPrefix)) return [current];
  return [current, current.slice('packages/catalog-data/'.length)];
}

export function getGeneratedAtForSourceFiles(pathnames: string[]): Date {
  if (pathnames.length === 0) {
    throw new Error('At least one source file is required');
  }

  const gitTimestamps = pathnames.map(getGitCommitTimestampForSourceFile);
  if (gitTimestamps.every((timestamp): timestamp is string => Boolean(timestamp))) {
    return selectLatestIsoTimestamp(gitTimestamps);
  }

  const sourceDateEpochTimestamp = getSourceDateEpochTimestamp();
  if (sourceDateEpochTimestamp) {
    return sourceDateEpochTimestamp;
  }

  const missingPaths = pathnames
    .filter((_, index) => !gitTimestamps[index])
    .map((pathname) => path.relative(monorepoRoot, pathname))
    .join(', ');
  throw new Error(
    `Cannot determine deterministic generatedAt for ${missingPaths}. Run in a git checkout with source history or set SOURCE_DATE_EPOCH.`,
  );
}

function readOptionalVersionedCharacterOverlay(pathname: string): VersionedCharacterOverlayMap {
  if (!fs.existsSync(pathname)) return { all: {}, versions: {}, sourceImages: emptySourceImageOverrides(), textReplacements: {} };
  return parseVersionedCharacterOverlayMap(readJson(pathname), path.relative(monorepoRoot, pathname));
}

function writeJsonFile(outputPath: string, data: unknown) {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

function removePublicDataArtifacts() {
  fs.rmSync(path.join(outputRoot, 'generated', 'public', 'data'), { recursive: true, force: true });
}

function normalizeImageSize(value: { width?: number; height?: number } | undefined): CharacterImageSize | undefined {
  if (!value) return undefined;
  const width = value.width;
  const height = value.height;
  if (
    typeof width !== 'number'
    || typeof height !== 'number'
    || !Number.isSafeInteger(width)
    || !Number.isSafeInteger(height)
    || width <= 0
    || height <= 0
  ) {
    return undefined;
  }
  return { width, height };
}

async function fetchImageBytes(imageUrl: string, range: string | undefined): Promise<Uint8Array | undefined> {
  const response = await fetch(imageUrl, {
    headers: range ? { range } : undefined,
  });
  if (!response.ok) return undefined;
  return new Uint8Array(await response.arrayBuffer());
}

export async function resolveRemoteImageSize(imageUrl: string): Promise<CharacterImageSize | undefined> {
  let url: URL;
  try {
    url = new URL(imageUrl);
  } catch {
    return undefined;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return undefined;
  }

  try {
    const rangedBytes = await fetchImageBytes(url.toString(), IMAGE_SIZE_RANGE_HEADER);
    const rangedSize = normalizeImageSize(rangedBytes ? readImageSize(rangedBytes) : undefined);
    if (rangedSize) return rangedSize;

    const fullBytes = await fetchImageBytes(url.toString(), undefined);
    return normalizeImageSize(fullBytes ? readImageSize(fullBytes) : undefined);
  } catch {
    return undefined;
  }
}

async function mapWithConcurrency<T, R>(
  values: readonly T[],
  concurrency: number,
  mapper: (value: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (values.length === 0) return [];

  const results = new Array<R>(values.length);
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < values.length) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      results[currentIndex] = await mapper(values[currentIndex], currentIndex);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, values.length) }, () => worker()),
  );

  return results;
}

async function resolveImageSizeMap(
  datasets: Record<ConcreteVersionKey, CharacterData>,
): Promise<Map<string, CharacterImageSize>> {
  if (process.env.DAOYUAN_CATALOG_ALLOW_REMOTE_IMAGE_PROBES !== 'true') {
    return new Map();
  }
  const imageUrls = [...new Set(
    REGISTERED_VERSION_KEYS.flatMap((version) => datasets[version].characters
      .flatMap((character) => {
        const urls: string[] = [];
        if (character.image && !character.imageSize) urls.push(character.image);
        const female = character.portraitVariants?.female;
        if (female?.image && !female.imageSize) urls.push(female.image);
        return urls;
      })
      .filter(Boolean)),
  )];

  const entries = await mapWithConcurrency(
    imageUrls,
    IMAGE_SIZE_FETCH_CONCURRENCY,
    async (imageUrl) => [imageUrl, await resolveRemoteImageSize(imageUrl)] as const,
  );

  return new Map(
    entries.filter((entry): entry is readonly [string, CharacterImageSize] => Boolean(entry[1])),
  );
}

function attachImageSizes(
  data: CharacterData,
  resolvedImageSizes: ReadonlyMap<string, CharacterImageSize>,
): CharacterData {
  return {
    ...data,
    characters: data.characters.map((character) => {
      const female = character.portraitVariants?.female;
      return {
        ...character,
        imageSize: character.image ? (resolvedImageSizes.get(character.image) ?? character.imageSize) : undefined,
        ...(female ? {
          portraitVariants: {
            ...character.portraitVariants,
            female: {
              ...female,
              imageSize: female.image ? (resolvedImageSizes.get(female.image) ?? female.imageSize) : undefined,
            },
          },
        } : {}),
      };
    }),
  };
}

export function applyImageAssetManifest(data: CharacterData, manifest: ImageAssetManifest): CharacterData {
  const assetByUsage = buildManifestUsageIndex(manifest);
  const assetBySourceUrl = buildManifestSourceUrlIndex(manifest);

  return {
    ...data,
    characters: data.characters.map((character) => {
      const maleAsset = findManifestAssetForCharacter(
        assetByUsage,
        assetBySourceUrl,
        data.sourceVersion,
        character.name,
        'male',
        character.image,
      );
      const femaleImage = character.portraitVariants?.female?.image;
      const femaleAsset = femaleImage
        ? findManifestAssetForCharacter(
          assetByUsage,
          assetBySourceUrl,
          data.sourceVersion,
          character.name,
          'female',
          femaleImage,
        )
        : undefined;

      const nextCharacter = maleAsset ? applyManifestAssetToDefaultPortrait(character, maleAsset) : character;
      if (!femaleAsset || !nextCharacter.portraitVariants?.female) return nextCharacter;

      return {
        ...nextCharacter,
        portraitVariants: {
          ...nextCharacter.portraitVariants,
          female: applyManifestAssetToPortrait(nextCharacter.portraitVariants.female, femaleAsset),
        },
      };
    }),
  };
}

function manifestUsageKey(version: ConcreteVersionKey, name: string, portraitVariant: PortraitVariant): string {
  return `${version}\u0000${name}\u0000${portraitVariant}`;
}

function buildManifestUsageIndex(manifest: ImageAssetManifest): Map<string, ImageAssetManifestEntry> {
  const index = new Map<string, ImageAssetManifestEntry>();
  for (const entry of Object.values(manifest.entries)) {
    for (const usage of entry.usages) {
      index.set(manifestUsageKey(usage.version, usage.name, usage.portraitVariant), entry);
    }
  }
  return index;
}

function buildManifestSourceUrlIndex(manifest: ImageAssetManifest): Map<string, ImageAssetManifestEntry> {
  const index = new Map<string, ImageAssetManifestEntry>();
  for (const entry of Object.values(manifest.entries)) {
    const sourceUrl = entry.sourceUrl.trim();
    if (sourceUrl) index.set(sourceUrl, entry);
  }
  return index;
}

function findManifestAssetForCharacter(
  usageIndex: ReadonlyMap<string, ImageAssetManifestEntry>,
  sourceUrlIndex: ReadonlyMap<string, ImageAssetManifestEntry>,
  version: CharacterData['sourceVersion'],
  name: string,
  portraitVariant: PortraitVariant,
  sourceImage: string | undefined,
): ImageAssetManifestEntry | undefined {
  const currentImage = sourceImage?.trim();
  if (!currentImage) return undefined;
  const asset = usageIndex.get(manifestUsageKey(version as ConcreteVersionKey, name, portraitVariant));
  if (asset?.sourceUrl === currentImage) return asset;

  const sourceAsset = sourceUrlIndex.get(currentImage);
  if (!sourceAsset) return undefined;
  return sourceAsset.usages.some((usage) => (
    usage.version === version
    && usage.portraitVariant === portraitVariant
  ))
    ? sourceAsset
    : undefined;
}

function applyManifestAssetToPortrait(
  portrait: CharacterPortraitAsset,
  asset: ImageAssetManifestEntry,
): CharacterPortraitAsset {
  return {
    ...portrait,
    image: asset.variants.portrait.url,
    imageSize: {
      width: asset.variants.portrait.width,
      height: asset.variants.portrait.height,
    },
    imageThumb: asset.variants.thumb.url,
    imageThumbSize: {
      width: asset.variants.thumb.width,
      height: asset.variants.thumb.height,
    },
    ...(asset.variants.og ? {
      imageOg: asset.variants.og.url,
      imageOgSize: {
        width: asset.variants.og.width,
        height: asset.variants.og.height,
      },
    } : {}),
  };
}

function applyManifestAssetToDefaultPortrait(
  character: CharacterData['characters'][number],
  asset: ImageAssetManifestEntry,
): CharacterData['characters'][number] {
  const portrait = applyManifestAssetToPortrait({ image: character.image }, asset);
  return {
    ...character,
    image: portrait.image,
    imageSize: portrait.imageSize,
    imageThumb: portrait.imageThumb,
    imageThumbSize: portrait.imageThumbSize,
    ...(portrait.imageOg ? { imageOg: portrait.imageOg } : {}),
    ...(portrait.imageOgSize ? { imageOgSize: portrait.imageOgSize } : {}),
  };
}

function writeDataset(version: ConcreteVersionKey, data: ReturnType<typeof buildCharacterData>) {
  const index = {
    schemaVersion: DATASET_INDEX_SCHEMA_VERSION,
    sourceVersion: version,
    generatedAt: data.generatedAt,
    stats: data.stats,
    characters: data.characters.map(({ id, name, aliases, realmTier }) => ({
      id,
      name,
      aliases,
      realmTier,
    })),
  } satisfies DatasetIndex;
  writeJsonFile(getDatasetIndexOutputPathForVersion(version), index);

  for (const character of data.characters) {
    writeJsonFile(getDatasetCharacterOutputPathForVersion(version, character.id), {
      schemaVersion: 1,
      sourceVersion: version,
      character,
    });
  }
}

function writeLoreDataset(version: ConcreteVersionKey, data: LoreData) {
  writeJsonFile(getDatasetLoreIndexOutputPathForVersion(version), {
    schemaVersion: 1,
    sourceVersion: version,
    generatedAt: data.generatedAt,
    stats: data.stats,
    entries: data.entries.map(({ id, category, title, keys, rawText }) => ({
      id,
      category,
      title,
      keys,
      searchText: buildSearchText([category, title, ...keys, rawText]),
    })),
  });

  for (const entry of data.entries) {
    writeJsonFile(getDatasetLoreOutputPathForVersion(version, entry.id), {
      schemaVersion: 1,
      sourceVersion: version,
      entry,
    });
  }
}

function writeFortuneDataset(version: ConcreteVersionKey, data: FortuneData) {
  writeJsonFile(getDatasetFortuneOutputPathForVersion(version), data);
}

type FeaturedTopFingerprintCharacter = Pick<CharacterRecord, 'id' | 'name' | 'realmTier'>;
type FeaturedTopFingerprintDatasets = Record<
  PublishedVersionKey,
  { characters: readonly FeaturedTopFingerprintCharacter[] }
>;

function compareFingerprintCharacters(
  left: FeaturedTopFingerprintCharacter,
  right: FeaturedTopFingerprintCharacter,
): number {
  if (left.id !== right.id) return left.id - right.id;
  if (left.name !== right.name) return left.name < right.name ? -1 : 1;
  if (left.realmTier === right.realmTier) return 0;
  return left.realmTier < right.realmTier ? -1 : 1;
}

export function buildApplauseFeaturedTopDatasetFingerprint(
  datasets: FeaturedTopFingerprintDatasets,
): string {
  const tuples = PUBLISHED_VERSION_KEYS.flatMap((version) => (
    [...datasets[version].characters]
      .sort(compareFingerprintCharacters)
      .map(({ id, name, realmTier }) => [version, id, name, realmTier] as const)
  ));
  return createHash('sha256').update(JSON.stringify(tuples)).digest('hex');
}

function writeDatasetIndexManifest(
  datasets: Record<ConcreteVersionKey, ReturnType<typeof buildCharacterData>>,
) {
  const fingerprint = buildApplauseFeaturedTopDatasetFingerprint(datasets);
  const lines = [
    '// This file is generated by packages/catalog-data/src/build/build-data.ts. Do not edit manually.',
    "import type { ConcreteVersionKey } from '@daoyuan/catalog/versioning';",
    '',
    `export const APPLAUSE_FEATURED_TOP_DATASET_FINGERPRINT = '${fingerprint}' as const;`,
    '',
    'export const datasetIndexLoaders: Record<ConcreteVersionKey, () => Promise<unknown>> = {',
    ...REGISTERED_VERSION_KEYS.map(
      (version) => `  ${version}: () => import('./${version}/index.json').then((module) => module.default),`,
    ),
    '};',
    '',
  ];

  const outputPath = getDatasetIndexManifestOutputPath();
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, lines.join('\n'), 'utf8');
}

function writeDatasetManifest(
  datasets: Record<ConcreteVersionKey, ReturnType<typeof buildCharacterData>>,
  loreDatasets: Record<ConcreteVersionKey, LoreData>,
) {
  const lines = [
    '// This file is generated by packages/catalog-data/src/build/build-data.ts. Do not edit manually.',
    "import type { ConcreteVersionKey } from '@daoyuan/catalog/versioning';",
    "import type { CharacterRecord } from '@daoyuan/catalog/character/domain';",
    "import type { FortuneData } from '@daoyuan/catalog/fortune/domain';",
    "import type { LoreCategory, LoreData, LoreRecord } from '@daoyuan/catalog/lore/domain';",
    '',
    'export type DatasetCharacterFile = {',
    '  schemaVersion: 1;',
    '  sourceVersion: ConcreteVersionKey;',
    '  character: CharacterRecord;',
    '};',
    '',
    'export type DatasetLoreIndex = {',
    '  schemaVersion: 1;',
    '  sourceVersion: ConcreteVersionKey;',
    '  generatedAt: string;',
    "  stats: LoreData['stats'];",
    '  entries: Array<{ id: number; category: LoreCategory; title: string; keys: string[]; searchText: string }>;',
    '};',
    '',
    'export type DatasetLoreFile = {',
    '  schemaVersion: 1;',
    '  sourceVersion: ConcreteVersionKey;',
    '  entry: LoreRecord;',
    '};',
    '',
    'export type DatasetFortuneIndex = FortuneData;',
    '',
    'type DatasetCharacterLoader = () => Promise<DatasetCharacterFile>;',
    'type DatasetLoreIndexLoader = () => Promise<DatasetLoreIndex>;',
    'type DatasetLoreLoader = () => Promise<DatasetLoreFile>;',
    'type DatasetFortuneIndexLoader = () => Promise<DatasetFortuneIndex>;',
    '',
    'function jsonDefault<T>(module: { default: unknown }): T {',
    '  return module.default as T;',
    '}',
    '',
    'export const datasetCharacterLoaders: Record<ConcreteVersionKey, Record<number, DatasetCharacterLoader>> = {',
  ];

  for (const version of REGISTERED_VERSION_KEYS) {
    lines.push(`  ${version}: {`);
    for (const character of datasets[version].characters) {
      lines.push(
        `    ${character.id}: () => import('./${version}/characters/${character.id}.json').then(jsonDefault<DatasetCharacterFile>),`,
      );
    }
    lines.push('  },');
  }

  lines.push(
    '};',
    '',
    'export const datasetLoreIndexLoaders: Record<ConcreteVersionKey, DatasetLoreIndexLoader> = {',
    ...REGISTERED_VERSION_KEYS.map(
      (version) => `  ${version}: () => import('./${version}/lore/index.json').then(jsonDefault<DatasetLoreIndex>),`,
    ),
    '};',
    '',
    'export const datasetLoreLoaders: Record<ConcreteVersionKey, Record<number, DatasetLoreLoader>> = {',
  );

  for (const version of REGISTERED_VERSION_KEYS) {
    lines.push(`  ${version}: {`);
    for (const entry of loreDatasets[version].entries) {
      lines.push(
        `    ${entry.id}: () => import('./${version}/lore/${entry.id}.json').then(jsonDefault<DatasetLoreFile>),`,
      );
    }
    lines.push('  },');
  }

  lines.push(
    '};',
    '',
    'export const datasetFortuneIndexLoaders: Record<ConcreteVersionKey, DatasetFortuneIndexLoader> = {',
    ...REGISTERED_VERSION_KEYS.map(
      (version) => `  ${version}: () => import('./${version}/fortunes/index.json').then(jsonDefault<DatasetFortuneIndex>),`,
    ),
    '};',
    '',
  );

  const outputPath = getDatasetManifestOutputPath();
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${lines.join('\n')}`, 'utf8');
}

function logDataSummary(version: ConcreteVersionKey, data: CharacterData, overlays: CharacterOverlayMap) {
  const missingRealm = data.characters.filter((item) => item.realmTier === '未知').map((item) => item.name);
  const missingGender = data.characters.filter((item) => item.gender === '未知').map((item) => item.name);
  const missingImage = data.characters.filter((item) => !item.image).map((item) => item.name);
  const missingImageSize = data.characters
    .filter((item) => item.image && !item.imageSize)
    .map((item) => item.name);

  console.log(`[data:${version}] source entries: ${data.stats.sourceEntries}`);
  console.log(`[data:${version}] characters: ${data.stats.characterCount}`);
  console.log(`[data:${version}] excluded entries: ${data.stats.excludedEntries}`);
  console.log(`[data:${version}] images: ${data.stats.imageCount}`);
  console.log(`[data:${version}] overlay entries: ${Object.keys(overlays).length}`);
  console.log(`[data:${version}] missing gender (${missingGender.length}): ${missingGender.join('、') || 'none'}`);
  console.log(`[data:${version}] missing realm (${missingRealm.length}): ${missingRealm.join('、') || 'none'}`);
  console.log(`[data:${version}] missing image (${missingImage.length}): ${missingImage.join('、') || 'none'}`);
  console.log(`[data:${version}] missing image size (${missingImageSize.length}): ${missingImageSize.join('、') || 'none'}`);
  console.log(`[dataset:${version}] wrote ${path.relative(monorepoRoot, getDatasetIndexOutputPathForVersion(version))}`);
}

function logLoreSummary(version: ConcreteVersionKey, data: LoreData) {
  const byCategory = Object.entries(data.stats.byCategory)
    .filter(([, count]) => count > 0)
    .map(([category, count]) => `${category}:${count}`)
    .join('、');
  console.log(`[lore:${version}] entries: ${data.stats.loreCount}`);
  console.log(`[lore:${version}] by category: ${byCategory || 'none'}`);
  console.log(`[lore:${version}] wrote ${path.relative(monorepoRoot, getDatasetLoreIndexOutputPathForVersion(version))}`);
}

function logFortuneSummary(version: ConcreteVersionKey, data: FortuneData) {
  const byCategory = Object.entries(data.stats.byCategory)
    .filter(([, count]) => count > 0)
    .map(([category, count]) => `${category}:${count}`)
    .join('、');
  console.log(`[fortunes:${version}] entries: ${data.stats.fortuneCount}`);
  console.log(`[fortunes:${version}] by category: ${byCategory || 'none'}`);
  console.log(`[fortunes:${version}] wrote ${path.relative(monorepoRoot, getDatasetFortuneOutputPathForVersion(version))}`);
}

interface ChangelogAddedItem {
  name: string;
  gender: string;
  realm: string;
  realmTier: string;
  affiliation: string;
  imageThumb: string;
  imageThumbSize?: CharacterImageSize;
}

interface ChangelogRemovedItem {
  name: string;
}

interface ChangelogSettingChange {
  field: string;
  oldValue: string;
  newValue: string;
}

interface ChangelogUpdatedItem {
  name: string;
  image?: {
    oldThumb: string;
    oldThumbSize?: CharacterImageSize;
    newThumb: string;
    newThumbSize?: CharacterImageSize;
  };
  settings: ChangelogSettingChange[];
  textUpdatedFields: string[];
  gender: string;
  realm: string;
  realmTier: string;
  affiliation: string;
  imageThumb: string;
  imageThumbSize?: CharacterImageSize;
}

interface ChangelogVersionEntry {
  version: ConcreteVersionKey;
  label: string;
  added: ChangelogAddedItem[];
  removed: ChangelogRemovedItem[];
  updated: ChangelogUpdatedItem[];
}

export function buildChangelog(datasets: Record<ConcreteVersionKey, CharacterData>): ChangelogVersionEntry[] {
  const changelog: ChangelogVersionEntry[] = [];

  for (let i = 0; i < REGISTERED_VERSION_KEYS.length; i++) {
    const version = REGISTERED_VERSION_KEYS[i];
    const label = VERSION_LABELS[version];
    const currentChars = datasets[version].characters;

    if (i === 0) {
      // Base version: all characters are considered "added" in the initial release
      changelog.push({
        version,
        label,
        added: currentChars.map((c) => ({
          name: c.name,
          gender: c.gender,
          realm: c.realm,
          realmTier: c.realmTier,
          affiliation: c.affiliation,
          imageThumb: c.imageThumb || '',
          ...(c.imageThumbSize ? { imageThumbSize: c.imageThumbSize } : {}),
        })),
        removed: [],
        updated: [],
      });
      continue;
    }

    const prevVersion = REGISTERED_VERSION_KEYS[i - 1];
    const prevChars = datasets[prevVersion].characters;

    const currentMap = new Map(currentChars.map((c) => [c.name, c]));
    const prevMap = new Map(prevChars.map((c) => [c.name, c]));

    const added = currentChars
      .filter((c) => !prevMap.has(c.name))
      .map((c) => ({
        name: c.name,
        gender: c.gender,
        realm: c.realm,
        realmTier: c.realmTier,
        affiliation: c.affiliation,
        imageThumb: c.imageThumb || '',
        ...(c.imageThumbSize ? { imageThumbSize: c.imageThumbSize } : {}),
      }));

    const removed = prevChars
      .filter((c) => !currentMap.has(c.name))
      .map((c) => ({
        name: c.name,
      }));

    const updated: ChangelogUpdatedItem[] = [];

    for (const c of currentChars) {
      const prevChar = prevMap.get(c.name);
      if (!prevChar) continue;

      const hasImageChange = prevChar.image !== c.image && c.image !== '';
      const settings: ChangelogSettingChange[] = [];
      if (prevChar.realm !== c.realm) {
        settings.push({ field: '境界', oldValue: prevChar.realm, newValue: c.realm });
      }
      if (prevChar.affiliation !== c.affiliation) {
        settings.push({ field: '宗门/势力', oldValue: prevChar.affiliation, newValue: c.affiliation });
      }
      if (prevChar.gender !== c.gender) {
        settings.push({ field: '性别', oldValue: prevChar.gender, newValue: c.gender });
      }

      const textFields = ['description', 'identity', 'position', 'appearance', 'personality', 'ability', 'deeds'] as const;
      const textUpdatedFields = textFields.filter((f) => (prevChar[f] || '') !== (c[f] || ''));

      if (hasImageChange || settings.length > 0 || textUpdatedFields.length > 0) {
        updated.push({
          name: c.name,
          image: hasImageChange
            ? {
                oldThumb: prevChar.imageThumb || '',
                ...(prevChar.imageThumbSize ? { oldThumbSize: prevChar.imageThumbSize } : {}),
                newThumb: c.imageThumb || '',
                ...(c.imageThumbSize ? { newThumbSize: c.imageThumbSize } : {}),
              }
            : undefined,
          settings,
          textUpdatedFields,
          gender: c.gender,
          realm: c.realm,
          realmTier: c.realmTier,
          affiliation: c.affiliation,
          imageThumb: c.imageThumb || '',
          ...(c.imageThumbSize ? { imageThumbSize: c.imageThumbSize } : {}),
        });
      }
    }

    changelog.push({
      version,
      label,
      added,
      removed,
      updated,
    });
  }

  // Write in reverse order so latest version is first
  changelog.reverse();

  return changelog;
}

function writeChangelog(datasets: Record<ConcreteVersionKey, CharacterData>) {
  const changelog = buildChangelog(datasets);

  const outputPath = path.join(outputRoot, 'generated', 'catalog', 'changelog.json');
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, JSON.stringify(changelog, null, 2) + '\n', 'utf8');
  console.log(`[changelog] wrote ${path.relative(monorepoRoot, outputPath)}`);
}

async function main() {
  const sources = Object.fromEntries(
    REGISTERED_VERSION_KEYS.map((version) => [version, readJson(getSourcePathForVersion(version))]),
  ) as Record<ConcreteVersionKey, unknown>;
  const mvuImages = Object.fromEntries(
    REGISTERED_VERSION_KEYS.map((version) => {
      const script = getMvuStatusScript(sources[version]);
      return [version, extractImageMapFromDeclaration(script, 'charPortraits')];
    }),
  ) as ImageMapsByVersion;
  const mvuFemalePortraitImages = Object.fromEntries(
    REGISTERED_VERSION_KEYS.map((version) => {
      const script = getMvuStatusScript(sources[version]);
      return [version, extractOptionalImageMapFromDeclaration(script, 'charPortraitsFemale')];
    }),
  ) as ImageMapsByVersion;
  const manualOverlays = readOptionalVersionedCharacterOverlay(manualOverlayPath);
  const sourceImages = applySourceImageOverrides(mvuImages, manualOverlays.sourceImages.images);
  const sourceFemalePortraitImages = applySourceImageOverrides(
    mvuFemalePortraitImages,
    manualOverlays.sourceImages.portraitVariants.female,
  );
  const imageAssetManifest = readImageAssetManifest(imageAssetManifestPath);
  const generatedAtSourceFiles = [
    ...REGISTERED_VERSION_KEYS.map(getSourcePathForVersion),
    ...(fs.existsSync(manualOverlayPath) && isGitTrackedSourceFile(manualOverlayPath) ? [manualOverlayPath] : []),
    ...(fs.existsSync(imageAssetManifestPath) && isGitTrackedSourceFile(imageAssetManifestPath) ? [imageAssetManifestPath] : []),
    ...(fs.existsSync(extractionSettingPath) && isGitTrackedSourceFile(extractionSettingPath) ? [extractionSettingPath] : []),
  ];
  const generatedAt = getGeneratedAtForSourceFiles(generatedAtSourceFiles);
  const datasets = {} as Record<ConcreteVersionKey, CharacterData>;
  const loreDatasets = {} as Record<ConcreteVersionKey, LoreData>;
  const fortuneDatasets = {} as Record<ConcreteVersionKey, FortuneData>;

  for (const version of REGISTERED_VERSION_KEYS) {
    const extractionConfig = loadExtractionConfig(version, extractionSettingPath);
    const imageMaps = imageMapsForVersion(version, sourceImages);
    const portraitVariantImageMaps = portraitVariantImageMapsForVersion(version, { female: sourceFemalePortraitImages });
    const overlays = scopeOverlayImagesToVersion(resolveCharacterOverlaysForVersion({}, manualOverlays, version), version);
    const data = buildCharacterData(
      sources[version],
      imageMaps,
      generatedAt,
      overlays,
      version,
      manualOverlays.textReplacements,
      extractionConfig,
      portraitVariantImageMaps,
    );
    datasets[version] = applyImageAssetManifest(data, imageAssetManifest);
    loreDatasets[version] = buildLoreData(sources[version], generatedAt, version, extractionConfig);
    fortuneDatasets[version] = buildFortuneData(sources[version], generatedAt, version);
  }

  const applauseCharacterRegistry = validateApplauseCharacterRegistry({
    schemaVersion: 1,
    characters: APPLAUSE_CHARACTERS,
  }, datasets);
  const publishedApplauseCharacterIds = new Set(PUBLISHED_VERSION_KEYS.flatMap((version) => (
    datasets[version].characters.map(({ id }) => id)
  )));
  const applauseCharacterRegistryOutputPath = getApplauseCharacterRegistryOutputPath();
  writeJsonFile(
    applauseCharacterRegistryOutputPath,
    buildPublicApplauseCharacterRegistry(applauseCharacterRegistry, publishedApplauseCharacterIds),
  );
  console.log(`[applause-registry] wrote ${path.relative(monorepoRoot, applauseCharacterRegistryOutputPath)}`);
  removePublicDataArtifacts();

  const resolvedImageSizes = await resolveImageSizeMap(datasets);

  const generatedCatalogRoot = path.join(outputRoot, 'generated', 'catalog');
  fs.rmSync(generatedCatalogRoot, { recursive: true, force: true });

  for (const version of REGISTERED_VERSION_KEYS) {
    const overlays = scopeOverlayImagesToVersion(resolveCharacterOverlaysForVersion({}, manualOverlays, version), version);
    const data = attachImageSizes(datasets[version], resolvedImageSizes);
    datasets[version] = data;
    writeDataset(version, data);
    logDataSummary(version, data, overlays);
    writeLoreDataset(version, loreDatasets[version]);
    logLoreSummary(version, loreDatasets[version]);
    writeFortuneDataset(version, fortuneDatasets[version]);
    logFortuneSummary(version, fortuneDatasets[version]);
  }

  writeDatasetIndexManifest(datasets);
  writeDatasetManifest(datasets, loreDatasets);
  writeChangelog(datasets);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
