import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  REGISTERED_VERSION_KEYS,
  PUBLISHED_VERSION_KEYS,
  getCatalogVersionRegistration,
  type ConcreteVersionKey,
  type PublishedVersionKey,
  VERSION_LABELS,
} from '@daoyuan/content/versioning';
import {
  characterPrimaryPortraitFor,
  type CharacterData,
  type CharacterRecord,
} from '@daoyuan/content/character/domain';
import type { ManagedImage } from '@daoyuan/content/images';
import {
  APPLAUSE_CHARACTERS,
  applauseCharacterRegistryCodec,
} from '@daoyuan/content/character/registry';
import type { FortuneData } from '@daoyuan/content/fortune/domain';
import type { LoreData } from '@daoyuan/content/lore/domain';
import {
  buildSearchText
} from '@daoyuan/search/substring';
import { buildTermIndex } from '@daoyuan/content/terms/index';
import {
  buildCharacterData,
  buildLoreData,
  emptySourceImageOverrides,
  emptyHistoryImages,
  parseVersionedCharacterOverlayMap,
  resolveCharacterOverlaysForVersion,
  type ExtractedCharacterData,
  type VersionedCharacterOverlayMap,
} from './data-cleaner';
import {
  loadExtractionConfig,
} from './extraction-config';
import { buildFortuneData } from './fortune-extractor';
import {
  buildCatalogSearchProjection,
  buildCatalogSearchVersionArtifacts,
  readCatalogSearchPinyinDictionary,
  type CatalogSearchVersionArtifacts,
} from './catalog-search-artifacts';
import {
  readImageAssetManifest,
  createImageProfileFingerprint,
  type ImageAssetManifest,
  type ImageAssetManifestEntry,
} from '../images/image-manifest';
import {
  applySourceImageOverrides,
  appendSourceImageHistory,
  discoverSourceImages,
  flattenSourceImageDomains,
  resolveSourceImageCharacterNames,
  resolveSourceImageLoreTitles,
  type SourceImageDomains,
  type SourceImageEntry,
  type SourceImageMap,
} from '../images/portrait-sources';
import { getOwnRecordValue } from '../own-record';
import {
  buildPublicApplauseCharacterRegistry,
  publicApplauseCharacterRegistryCodec,
  validateApplauseCharacterRegistry,
} from '../applause/applause-character-registry';
import {
  catalogChangelogCodec,
  datasetCharacterCodec,
  datasetFortuneIndexCodec,
  datasetIndexCodec,
  datasetLoreFileCodec,
  datasetLoreIndexCodec,
  type CatalogChangelogArtifactEntry,
  type CatalogChangelogPortrait,
  type CatalogChangelogSettingChange,
  type CatalogChangelogUpdatedItem,
  type DatasetIndex,
} from '@daoyuan/data/artifacts';
import {
  encodeTermSummaryFile,
  readTermSummaryFile,
  termSummaryOutputPath,
  validateTermSummaryFile,
  MAX_TERM_SUMMARY_CHARS,
  TERM_SUMMARY_PROMPT_VERSION,
  type TermSummaryFile,
} from '@daoyuan/data/term-summaries';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const monorepoRoot = path.resolve(packageRoot, '../..');
const manualOverlayPath = path.join(packageRoot, 'data/catalog/character-overrides.json');
const imageAssetManifestPath = path.join(packageRoot, 'data/catalog/image-assets.json');
const extractionSettingPath = path.join(packageRoot, 'data/catalog/extraction-settings.json');
const searchPinyinDictionaryPath = path.join(
  packageRoot,
  'data/catalog/search-pinyin-dictionary.json',
);

/** Artifact destinations for one build run; tests pass an isolated output root. */
type BuildPaths = Readonly<{
  datasetManifest(): string;
  datasetIndexManifest(): string;
  datasetIndex(version: ConcreteVersionKey): string;
  datasetCharacter(version: ConcreteVersionKey, id: number): string;
  loreIndex(version: ConcreteVersionKey): string;
  loreFile(version: ConcreteVersionKey, id: number): string;
  fortuneIndex(version: ConcreteVersionKey): string;
  termSummary(version: ConcreteVersionKey): string;
  searchArtifact(version: ConcreteVersionKey, filename: string): string;
  searchRevisions(): string;
  searchManifestModule(): string;
  applauseRegistry(): string;
  generatedCatalogRoot(): string;
  publicDataRoot(): string;
}>;

function createBuildPaths(outputRoot: string): BuildPaths {
  const inGenerated = (...segments: string[]) => (
    path.join(outputRoot, 'generated', ...segments)
  );
  const inCatalog = (...segments: string[]) => inGenerated('catalog', ...segments);

  return {
    datasetManifest: () => inCatalog('manifest.ts'),
    datasetIndexManifest: () => inCatalog('index-manifest.ts'),
    datasetIndex: (version) => inCatalog(version, 'index.json'),
    datasetCharacter: (version, id) => inCatalog(version, 'characters', `${id}.json`),
    loreIndex: (version) => inCatalog(version, 'lore', 'index.json'),
    loreFile: (version, id) => inCatalog(version, 'lore', `${id}.json`),
    fortuneIndex: (version) => inCatalog(version, 'fortunes', 'index.json'),
    termSummary: (version) => inCatalog(version, 'term-summaries.json'),
    searchArtifact: (version, filename) => inCatalog(version, 'search', filename),
    searchRevisions: () => inCatalog('search-revisions.ts'),
    searchManifestModule: () => inCatalog('search-manifest.mjs'),
    applauseRegistry: () => inGenerated('public', 'applause-character-registry.json'),
    generatedCatalogRoot: () => inCatalog(),
    publicDataRoot: () => inGenerated('public', 'data'),
  };
}

const defaultPaths = createBuildPaths(
  process.env.DATASET_OUTPUT_ROOT
    ? path.resolve(process.env.DATASET_OUTPUT_ROOT)
    : packageRoot,
);

type CatalogArtifactData = CharacterData;

export function getSourcePathForVersion(version: ConcreteVersionKey): string {
  const { sourceFile } = getCatalogVersionRegistration(version);
  return path.join(packageRoot, sourceFile);
}

function readJson(pathname: string): unknown {
  return JSON.parse(fs.readFileSync(pathname, 'utf8')) as unknown;
}

export function getImagesPathForVersion(version: ConcreteVersionKey): string {
  return path.join(packageRoot, 'data', 'catalog', 'versions', version, 'images.json');
}

function getSourceDateEpochTimestamp(): Date | undefined {
  const sourceDateEpoch = process.env.SOURCE_DATE_EPOCH;
  if (!sourceDateEpoch) {
    return undefined;
  }

  if (!/^\d+$/.test(sourceDateEpoch)) {
    throw new Error('SOURCE_DATE_EPOCH must be a non-negative integer epoch timestamp');
  }

  const timestamp = new Date(Number(sourceDateEpoch) * 1000);
  if (!Number.isFinite(timestamp.getTime())) {
    throw new Error('SOURCE_DATE_EPOCH must be a valid epoch timestamp');
  }
  return timestamp;
}

function getGitCommitTimestampForSourceFile(pathname: string, repositoryRoot: string): string | undefined {
  const git = (...args: string[]) => execFileSync('git', ['-C', repositoryRoot, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  let relativePath = path.relative(repositoryRoot, pathname).replaceAll(path.sep, '/');
  let revision = 'HEAD';
  try {
    for (;;) {
      // Skip unrelated commits on this parent chain. --follow cannot track
      // a rename on one merge parent and an edit on another reliably.
      const [commit, parents = '', timestamp] = git(
        'log', '-1', '--first-parent', '--no-patch', '--format=%H%x00%P%x00%cI',
        revision, '--', relativePath,
      ).trim().split('\0');
      if (!commit) return undefined;

      let unchangedParent: string | undefined;
      for (const parent of parents.split(' ').filter(Boolean)) {
        // Compare the whole trees: restricting the diff to the destination
        // would hide a rename's source on this particular merge parent.
        const changes = git(
          'diff-tree', '-r', '--no-commit-id', '--name-status', '-z',
          '--find-renames=100%', parent, commit,
        ).split('\0');
        let parentPath: string | undefined = relativePath;
        for (let index = 0; index < changes.length - 1;) {
          const status = changes[index++]!;
          const from = changes[index++]!;
          const to = status.startsWith('R') ? changes[index++]! : from;
          if (to === relativePath) {
            parentPath = status === 'R100' ? from : undefined;
            break;
          }
        }
        if (parentPath !== undefined) {
          unchangedParent = parent;
          relativePath = parentPath;
          break;
        }
      }
      // New content differs from every parent; unchanged content inherits
      // its parent's history, even when it arrived under another path.
      if (unchangedParent === undefined) return timestamp;
      revision = unchangedParent;
    }
  } catch {
    // Missing history uses the explicit epoch fallback below.
    return undefined;
  }
}

function isGitTrackedSourceFile(pathname: string): boolean {
  try {
    execFileSync('git', ['-C', monorepoRoot, 'ls-files', '--error-unmatch', '--', pathname], {
      stdio: ['ignore', 'ignore', 'ignore'],
    });
    return true;
  } catch {
    return false;
  }
}

function hasCompleteGitHistory(repositoryRoot: string): boolean {
  try {
    return execFileSync('git', ['-C', repositoryRoot, 'rev-parse', '--is-shallow-repository'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim() === 'false';
  } catch {
    return false;
  }
}

export function getGeneratedAtForSourceFiles(pathnames: string[], repositoryRoot = monorepoRoot): Date {
  if (pathnames.length === 0) {
    throw new Error('At least one source file is required');
  }

  // A shallow boundary can look like an input's creation commit. Never use
  // that checkout-dependent timestamp as source provenance.
  const hasHistory = hasCompleteGitHistory(repositoryRoot);
  const gitTimestamps = pathnames.map((pathname) => hasHistory
    ? getGitCommitTimestampForSourceFile(pathname, repositoryRoot)
    : undefined);
  if (gitTimestamps.every((timestamp): timestamp is string => Boolean(timestamp))) {
    return new Date(Math.max(...gitTimestamps.map((timestamp) => Date.parse(timestamp))));
  }

  const sourceDateEpochTimestamp = getSourceDateEpochTimestamp();
  if (sourceDateEpochTimestamp) {
    return sourceDateEpochTimestamp;
  }

  const missingPaths = pathnames
    .filter((_, index) => !gitTimestamps[index])
    .map((pathname) => path.relative(repositoryRoot, pathname))
    .join(', ');
  throw new Error(
    `Cannot determine deterministic generatedAt for ${missingPaths}. Run in a git checkout with full source history or set SOURCE_DATE_EPOCH.`,
  );
}

function readOptionalVersionedCharacterOverlay(pathname: string): VersionedCharacterOverlayMap {
  if (!fs.existsSync(pathname)) {
    return {
      all: {},
      versions: {},
      sourceImages: emptySourceImageOverrides(),
      historyImages: emptyHistoryImages(),
      textReplacements: {},
    };
  }
  return parseVersionedCharacterOverlayMap(readJson(pathname), path.relative(monorepoRoot, pathname));
}

function writeJsonFile(outputPath: string, data: unknown) {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

function writeCanonicalJsonFile(outputPath: string, value: string): void {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, value, 'utf8');
}

function removePublicDataArtifacts(paths: BuildPaths) {
  fs.rmSync(paths.publicDataRoot(), { recursive: true, force: true });
}

function manifestUsageKey(
  version: ConcreteVersionKey,
  name: string,
  index: number,
): string {
  return `${version}\u0000${name}\u0000${index}`;
}

function buildManifestUsageIndex(
  manifest: ImageAssetManifest,
): Map<string, ImageAssetManifestEntry> {
  const index = new Map<string, ImageAssetManifestEntry>();
  for (const entry of Object.values(manifest.entries)) {
    for (const usage of entry.usages) {
      const key = manifestUsageKey(
        usage.version,
        usage.name,
        usage.index,
      );
      if (index.has(key)) {
        throw new Error(`Image Manifest contains duplicate usage: ${key}`);
      }
      index.set(key, entry);
    }
  }
  return index;
}

function projectManagedImage(
  sourceImage: SourceImageMap[string][number],
  entry: ImageAssetManifestEntry,
): ManagedImage {
  return {
    theme: sourceImage.theme,
    tags: [...sourceImage.tags],
    ...(sourceImage.comment === undefined ? {} : { comment: sourceImage.comment }),
    url: entry.variants.image.url,
    width: entry.variants.image.width,
    height: entry.variants.image.height,
    blurDataURL: entry.variants.image.blurDataURL,
    og: {
      url: entry.variants.og.url,
      width: entry.variants.og.width,
      height: entry.variants.og.height,
    },
  };
}

type ManagedImageProjector = (
  entityType: SourceImageEntry['entityType'],
  name: string,
  index: number,
  sourceImage: SourceImageMap[string][number],
) => ManagedImage;

function createManagedImageProjector(
  version: ConcreteVersionKey,
  sourceImages: SourceImageDomains,
  manifest: ImageAssetManifest,
): ManagedImageProjector {
  const expectedProfile = createImageProfileFingerprint();
  if (manifest.profileFingerprint !== expectedProfile) {
    throw new Error(
      `Image Manifest profile is stale: expected ${expectedProfile}, got ${
        manifest.profileFingerprint
      }`,
    );
  }

  const usageIndex = buildManifestUsageIndex(manifest);
  const sourceEntries = flattenSourceImageDomains(version, sourceImages);
  const expectedUsageKeys = new Set(sourceEntries.map((entry) => (
    manifestUsageKey(entry.version, entry.name, entry.index)
  )));
  for (const entry of Object.values(manifest.entries)) {
    for (const usage of entry.usages) {
      if (usage.version !== version) continue;
      const key = manifestUsageKey(usage.version, usage.name, usage.index);
      if (!expectedUsageKeys.has(key)) {
        throw new Error(`Image Manifest contains stale usage: ${key}`);
      }
    }
  }

  return (entityType, name, index, sourceImage) => {
    const key = manifestUsageKey(version, name, index);
    const manifestEntry = usageIndex.get(key);
    if (!manifestEntry) {
      throw new Error(`Image Manifest is missing usage for ${entityType}: ${key}`);
    }
    if (manifestEntry.sourceUrl !== sourceImage.url) {
      throw new Error(
        `Image Manifest source mismatch for ${entityType} ${key}: expected ${
          sourceImage.url
        }, got ${manifestEntry.sourceUrl}`,
      );
    }
    return projectManagedImage(sourceImage, manifestEntry);
  };
}

function projectCharacterImages(
  data: ExtractedCharacterData,
  sourceImages: SourceImageMap,
  projector: ManagedImageProjector,
): CatalogArtifactData {
  const characterNames = new Set(data.characters.map(({ name }) => name));
  for (const name of Object.keys(sourceImages)) {
    if (!characterNames.has(name)) {
      throw new Error(`${data.sourceVersion} images reference unknown character: ${name}`);
    }
  }

  const characters = data.characters.map((character) => {
    const images = (getOwnRecordValue(sourceImages, character.name) ?? []).map(
      (sourceImage, index) => projector(
        'character',
        character.name,
        index,
        sourceImage,
      ),
    );
    return { ...character, images };
  });

  return {
    ...data,
    stats: {
      ...data.stats,
      imageCount: characters.reduce(
        (count, character) => count + character.images.length,
        0,
      ),
      femalePortraitVariantCount: characters.filter(
        (character) => character.images.some((image) => image.theme === 'female'),
      ).length,
      missingImageCount: characters.filter(
        (character) => !character.images.some((image) => (
          image.theme !== 'female' && image.theme !== 'special'
        )),
      ).length,
    },
    characters,
  };
}

function projectLoreImages(
  data: LoreData,
  sourceImages: SourceImageMap,
  projector: ManagedImageProjector,
): LoreData {
  const loreTitles = new Set<string>();
  for (const entry of data.entries) {
    if (loreTitles.has(entry.title) && Object.hasOwn(sourceImages, entry.title)) {
      throw new Error(
        `${data.sourceVersion} sect image title is ambiguous: ${entry.title}`,
      );
    }
    loreTitles.add(entry.title);
  }
  for (const title of Object.keys(sourceImages)) {
    if (!loreTitles.has(title)) {
      throw new Error(`${data.sourceVersion} images reference unknown Lore title: ${title}`);
    }
  }

  return {
    ...data,
    entries: data.entries.map((entry) => ({
      ...entry,
      images: (getOwnRecordValue(sourceImages, entry.title) ?? []).map(
        (sourceImage, index) => projector(
          'sect',
          entry.title,
          index,
          sourceImage,
        ),
      ),
    })),
  };
}

export function applyImageAssetManifest(
  characterData: ExtractedCharacterData,
  loreData: LoreData,
  sourceImages: SourceImageDomains,
  manifest: ImageAssetManifest,
): Readonly<{ characters: CatalogArtifactData; lore: LoreData }> {
  if (characterData.sourceVersion !== loreData.sourceVersion) {
    throw new Error('Character and Lore image projections must use the same source version');
  }
  const projector = createManagedImageProjector(
    characterData.sourceVersion,
    sourceImages,
    manifest,
  );
  return {
    characters: projectCharacterImages(characterData, sourceImages.character, projector),
    lore: projectLoreImages(loreData, sourceImages.sect, projector),
  };
}

function writeDataset(
  paths: BuildPaths,
  version: ConcreteVersionKey,
  data: CatalogArtifactData,
  overlayCount: number,
) {
  const index = {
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
  writeJsonFile(paths.datasetIndex(version), datasetIndexCodec.encode(index));

  for (const character of data.characters) {
    writeJsonFile(paths.datasetCharacter(version, character.id), datasetCharacterCodec.encode({
      sourceVersion: version,
      character,
    }));
  }

  const missingRealm = data.characters.filter((item) => item.realmTier === '未知').map((item) => item.name);
  const missingGender = data.characters.filter((item) => item.gender === '未知').map((item) => item.name);
  const missingImage = data.characters
    .filter((item) => !item.images.some((image) => (
      image.theme !== 'female' && image.theme !== 'special'
    )))
    .map((item) => item.name);
  const missingImageSize = data.characters
    .filter((item) => item.images.some(
      (image) => image.width <= 0 || image.height <= 0,
    ))
    .map((item) => item.name);

  console.log(`[data:${version}] source entries: ${data.stats.sourceEntries}`);
  console.log(`[data:${version}] characters: ${data.stats.characterCount}`);
  console.log(`[data:${version}] excluded entries: ${data.stats.excludedEntries}`);
  console.log(`[data:${version}] images: ${data.stats.imageCount}`);
  console.log(`[data:${version}] overlay entries: ${overlayCount}`);
  console.log(`[data:${version}] missing gender (${missingGender.length}): ${missingGender.join('、') || 'none'}`);
  console.log(`[data:${version}] missing realm (${missingRealm.length}): ${missingRealm.join('、') || 'none'}`);
  console.log(`[data:${version}] missing image (${missingImage.length}): ${missingImage.join('、') || 'none'}`);
  console.log(`[data:${version}] missing image size (${missingImageSize.length}): ${missingImageSize.join('、') || 'none'}`);
  console.log(`[dataset:${version}] wrote ${path.relative(monorepoRoot, paths.datasetIndex(version))}`);
}

function formatCategoryCounts(byCategory: Record<string, number>): string {
  return Object.entries(byCategory)
    .filter(([, count]) => count > 0)
    .map(([category, count]) => `${category}:${count}`)
    .join('、') || 'none';
}

function writeLoreDataset(paths: BuildPaths, version: ConcreteVersionKey, data: LoreData) {
  writeJsonFile(paths.loreIndex(version), datasetLoreIndexCodec.encode({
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
  }));

  for (const entry of data.entries) {
    writeJsonFile(paths.loreFile(version, entry.id), datasetLoreFileCodec.encode({
      sourceVersion: version,
      entry,
    }));
  }

  console.log(`[lore:${version}] entries: ${data.stats.loreCount}`);
  console.log(`[lore:${version}] by category: ${formatCategoryCounts(data.stats.byCategory)}`);
  console.log(`[lore:${version}] wrote ${path.relative(monorepoRoot, paths.loreIndex(version))}`);
}

function writeFortuneDataset(paths: BuildPaths, version: ConcreteVersionKey, data: FortuneData) {
  writeJsonFile(paths.fortuneIndex(version), datasetFortuneIndexCodec.encode({
    sourceVersion: version,
    generatedAt: data.generatedAt,
    stats: data.stats,
    categories: data.categories,
    fortunes: data.fortunes,
  }));

  console.log(`[fortunes:${version}] entries: ${data.stats.fortuneCount}`);
  console.log(`[fortunes:${version}] by category: ${formatCategoryCounts(data.stats.byCategory)}`);
  console.log(`[fortunes:${version}] wrote ${path.relative(monorepoRoot, paths.fortuneIndex(version))}`);
}

function writeCatalogSearchArtifacts(
  paths: BuildPaths,
  version: ConcreteVersionKey,
  artifacts: CatalogSearchVersionArtifacts,
): void {
  writeCanonicalJsonFile(
    paths.searchArtifact(version, 'manifest.json'),
    artifacts.manifestPayload.bytes,
  );
  for (const scope of ['characters', 'lore', 'fortunes'] as const) {
    writeCanonicalJsonFile(
      paths.searchArtifact(version, `${scope}.orama.json`),
      artifacts.scopes[scope].orama.bytes,
    );
    writeCanonicalJsonFile(
      paths.searchArtifact(version, `${scope}.legacy.json`),
      artifacts.scopes[scope].legacy.bytes,
    );
  }
}

function writeCatalogSearchGeneratedModules(
  paths: BuildPaths,
  artifacts: Record<ConcreteVersionKey, CatalogSearchVersionArtifacts>,
): void {
  const revisionLines = [
    '// This file is generated by packages/data/src/build/build-data.ts. Do not edit manually.',
    "import type { ConcreteVersionKey } from '@daoyuan/content/versioning';",
    '',
    'export const catalogSearchRevisions: Readonly<Record<ConcreteVersionKey, `sha256:${string}`>> = {',
    ...REGISTERED_VERSION_KEYS.map(
      (version) => `  ${version}: '${artifacts[version].searchRevision}',`,
    ),
    '};',
    '',
  ];
  const revisionOutputPath = paths.searchRevisions();
  fs.mkdirSync(path.dirname(revisionOutputPath), { recursive: true });
  fs.writeFileSync(revisionOutputPath, revisionLines.join('\n'), 'utf8');

  const manifestLines = [
    '// This file is generated by packages/data/src/build/build-data.ts. Do not edit manually.',
    "import { readFile } from 'node:fs/promises';",
    '',
    'export const catalogSearchManifestLoaders = {',
    ...REGISTERED_VERSION_KEYS.map(
      (version) => `  ${version}: () => readFile(new URL('./${version}/search/manifest.json', import.meta.url)),`,
    ),
    '};',
    '',
    'export const catalogSearchArtifactLoaders = {',
  ];
  for (const version of REGISTERED_VERSION_KEYS) {
    manifestLines.push(`  ${version}: {`);
    for (const scope of ['characters', 'lore', 'fortunes'] as const) {
      manifestLines.push(
        `    ${scope}: {`,
        `      orama: () => readFile(new URL('./${version}/search/${scope}.orama.json', import.meta.url)),`,
        `      legacy: () => readFile(new URL('./${version}/search/${scope}.legacy.json', import.meta.url)),`,
        '    },',
      );
    }
    manifestLines.push('  },');
  }
  manifestLines.push('};', '');
  const manifestOutputPath = paths.searchManifestModule();
  fs.mkdirSync(path.dirname(manifestOutputPath), { recursive: true });
  fs.writeFileSync(manifestOutputPath, manifestLines.join('\n'), 'utf8');
  fs.writeFileSync(
    path.join(path.dirname(manifestOutputPath), 'search-manifest.d.mts'),
    [
      "import type { ConcreteVersionKey } from '@daoyuan/content/versioning';",
      '',
      'type SearchArtifactLoader = () => Promise<Uint8Array>;',
      '',
      'export const catalogSearchManifestLoaders: Record<ConcreteVersionKey, SearchArtifactLoader>;',
      'export const catalogSearchArtifactLoaders: Record<ConcreteVersionKey, Record<"characters" | "lore" | "fortunes", Record<"orama" | "legacy", SearchArtifactLoader>>>;',
      '',
    ].join('\n'),
    'utf8',
  );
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
  paths: BuildPaths,
  datasets: Record<ConcreteVersionKey, CatalogArtifactData>,
) {
  const fingerprint = buildApplauseFeaturedTopDatasetFingerprint(datasets);
  const lines = [
    '// This file is generated by packages/data/src/build/build-data.ts. Do not edit manually.',
    "import type { ConcreteVersionKey } from '@daoyuan/content/versioning';",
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

  const outputPath = paths.datasetIndexManifest();
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, lines.join('\n'), 'utf8');
}

function writeDatasetManifest(
  paths: BuildPaths,
  datasets: Record<ConcreteVersionKey, CatalogArtifactData>,
  loreDatasets: Record<ConcreteVersionKey, LoreData>,
) {
  const lines = [
    '// This file is generated by packages/data/src/build/build-data.ts. Do not edit manually.',
    "import type { ConcreteVersionKey } from '@daoyuan/content/versioning';",
    '',
    'type DatasetArtifactLoader = () => Promise<unknown>;',
    '',
    'function jsonDefault(module: { default: unknown }): unknown {',
    '  return module.default;',
    '}',
    '',
    'export const datasetCharacterLoaders: Record<ConcreteVersionKey, Record<number, DatasetArtifactLoader>> = {',
  ];

  for (const version of REGISTERED_VERSION_KEYS) {
    lines.push(`  ${version}: {`);
    for (const character of datasets[version].characters) {
      lines.push(
        `    ${character.id}: () => import('./${version}/characters/${character.id}.json').then(jsonDefault),`,
      );
    }
    lines.push('  },');
  }

  lines.push(
    '};',
    '',
    'export const datasetLoreIndexLoaders: Record<ConcreteVersionKey, DatasetArtifactLoader> = {',
    ...REGISTERED_VERSION_KEYS.map(
      (version) => `  ${version}: () => import('./${version}/lore/index.json').then(jsonDefault),`,
    ),
    '};',
    '',
    'export const datasetLoreLoaders: Record<ConcreteVersionKey, Record<number, DatasetArtifactLoader>> = {',
  );

  for (const version of REGISTERED_VERSION_KEYS) {
    lines.push(`  ${version}: {`);
    for (const entry of loreDatasets[version].entries) {
      lines.push(
        `    ${entry.id}: () => import('./${version}/lore/${entry.id}.json').then(jsonDefault),`,
      );
    }
    lines.push('  },');
  }

  lines.push(
    '};',
    '',
    'export const datasetFortuneIndexLoaders: Record<ConcreteVersionKey, DatasetArtifactLoader> = {',
    ...REGISTERED_VERSION_KEYS.map(
      (version) => `  ${version}: () => import('./${version}/fortunes/index.json').then(jsonDefault),`,
    ),
    '};',
    '',
    'export const termSummaryLoaders: Record<ConcreteVersionKey, DatasetArtifactLoader> = {',
    ...REGISTERED_VERSION_KEYS.map(
      (version) => `  ${version}: () => import('./${version}/term-summaries.json').then(jsonDefault),`,
    ),
    '};',
    '',
  );

  const outputPath = paths.datasetManifest();
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${lines.join('\n')}`, 'utf8');
}

function changelogPortraitFor(character: CharacterRecord): CatalogChangelogPortrait {
  const portrait = characterPrimaryPortraitFor(character);
  if (!portrait) {
    throw new Error(`Changelog character is missing a canonical portrait: ${character.name}`);
  }
  return {
    url: portrait.url,
    width: portrait.width,
    height: portrait.height,
    blurDataURL: portrait.blurDataURL,
  };
}

export function buildChangelog(datasets: Record<ConcreteVersionKey, CharacterData>): CatalogChangelogArtifactEntry[] {
  const changelog: CatalogChangelogArtifactEntry[] = [];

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
          portrait: changelogPortraitFor(c),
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
        portrait: changelogPortraitFor(c),
      }));

    const removed = prevChars
      .filter((c) => !currentMap.has(c.name))
      .map((c) => ({
        name: c.name,
      }));

    const updated: CatalogChangelogUpdatedItem[] = [];

    for (const c of currentChars) {
      const prevChar = prevMap.get(c.name);
      if (!prevChar) continue;

      const previousPortrait = characterPrimaryPortraitFor(prevChar);
      const currentPortrait = characterPrimaryPortraitFor(c);
      const hasImageChange = previousPortrait?.url !== currentPortrait?.url
        && currentPortrait !== undefined;
      const settings: CatalogChangelogSettingChange[] = [];
      if (prevChar.realm !== c.realm) {
        settings.push({ field: '境界', oldValue: prevChar.realm, newValue: c.realm });
      }
      if (prevChar.affiliation !== c.affiliation) {
        settings.push({ field: '宗门/势力', oldValue: prevChar.affiliation, newValue: c.affiliation });
      }
      if (prevChar.gender !== c.gender) {
        settings.push({ field: '性别', oldValue: prevChar.gender, newValue: c.gender });
      }

      const textFields = ['rawText', 'description', 'identity', 'position', 'appearance', 'personality', 'ability', 'deeds'] as const;
      const textUpdatedFields = textFields.filter((f) => (prevChar[f] || '') !== (c[f] || ''));

      if (hasImageChange || settings.length > 0 || textUpdatedFields.length > 0) {
        updated.push({
          name: c.name,
          image: hasImageChange
            ? {
                oldPortrait: changelogPortraitFor(prevChar),
                newPortrait: changelogPortraitFor(c),
              }
            : undefined,
          settings,
          textUpdatedFields,
          gender: c.gender,
          realm: c.realm,
          realmTier: c.realmTier,
          affiliation: c.affiliation,
          portrait: changelogPortraitFor(c),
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

function writeChangelog(paths: BuildPaths, datasets: Record<ConcreteVersionKey, CharacterData>) {
  const changelog = buildChangelog(datasets);

  const outputPath = path.join(paths.generatedCatalogRoot(), 'changelog.json');
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(
    outputPath,
    `${JSON.stringify(catalogChangelogCodec.encode({ entries: changelog }), null, 2)}\n`,
    'utf8',
  );
  console.log(`[changelog] wrote ${path.relative(monorepoRoot, outputPath)}`);
}

/** The origins committed catalog term indexes are built with. */
export const CATALOG_TERM_INDEX_ORIGINS = Object.freeze({
  canonicalOrigin: 'https://daoyuan.mayuworld.com',
  assetOrigin: 'https://cdn.daoyuan.mayuworld.com',
  appOrigin: 'https://daoyuan.mayuworld.com',
});

export type BuildCatalogDataOptions = Readonly<{
  /** Artifact destination root; defaults to DATASET_OUTPUT_ROOT or the package. */
  outputRoot?: string;
  /**
   * `unchecked` builds a staging catalog whose term summaries may be stale,
   * so summary maintenance can read the current records. Committed builds
   * always validate.
   */
  termSummaries?: 'validate' | 'unchecked';
}>;

/**
 * The inputs whose newest source commit time is the catalog `generatedAt`:
 * every registered card and images-json snapshot, and the tracked shared
 * catalog inputs.
 */
export function catalogTimestampInputs(): string[] {
  return [
    ...REGISTERED_VERSION_KEYS.map(getSourcePathForVersion),
    ...REGISTERED_VERSION_KEYS
      .filter((version) => loadExtractionConfig(version, extractionSettingPath).imageDiscovery === 'images-json')
      .map(getImagesPathForVersion),
    ...(fs.existsSync(manualOverlayPath) && isGitTrackedSourceFile(manualOverlayPath) ? [manualOverlayPath] : []),
    ...(fs.existsSync(imageAssetManifestPath) && isGitTrackedSourceFile(imageAssetManifestPath) ? [imageAssetManifestPath] : []),
    ...(fs.existsSync(extractionSettingPath) && isGitTrackedSourceFile(extractionSettingPath) ? [extractionSettingPath] : []),
  ];
}

export async function buildCatalogData(options?: BuildCatalogDataOptions) {
  const paths = options?.outputRoot === undefined
    ? defaultPaths
    : createBuildPaths(path.resolve(options.outputRoot));
  const sources = Object.fromEntries(
    REGISTERED_VERSION_KEYS.map((version) => [version, readJson(getSourcePathForVersion(version))]),
  ) as Record<ConcreteVersionKey, unknown>;
  const manualOverlays = readOptionalVersionedCharacterOverlay(manualOverlayPath);
  const extractionConfigs = Object.fromEntries(REGISTERED_VERSION_KEYS.map((version) => (
    [version, loadExtractionConfig(version, extractionSettingPath)]
  ))) as Record<ConcreteVersionKey, ReturnType<typeof loadExtractionConfig>>;
  const discoveredSourceImages = Object.fromEntries(REGISTERED_VERSION_KEYS.map((version) => {
    const sourcePath = getSourcePathForVersion(version);
    const imagesPath = getImagesPathForVersion(version);
    const extractionConfig = extractionConfigs[version];
    const discovered = discoverSourceImages({
      imageDiscovery: extractionConfig.imageDiscovery,
      source: sources[version],
      sourceLabel: path.relative(monorepoRoot, sourcePath),
      ...(extractionConfig.imageDiscovery === 'images-json'
        ? {
            imagesJson: readJson(imagesPath),
            imagesLabel: path.relative(monorepoRoot, imagesPath),
          }
        : {}),
    });
    return [
      version,
      {
        character: appendSourceImageHistory(
          applySourceImageOverrides(
            discovered.character,
            manualOverlays.sourceImages[version],
          ),
          manualOverlays.historyImages[version],
        ),
        sect: discovered.sect,
      },
    ];
  })) as Record<ConcreteVersionKey, SourceImageDomains>;
  const imageAssetManifest = readImageAssetManifest(imageAssetManifestPath);
  const generatedAt = getGeneratedAtForSourceFiles(catalogTimestampInputs());
  const datasets = {} as Record<ConcreteVersionKey, CatalogArtifactData>;
  const loreDatasets = {} as Record<ConcreteVersionKey, LoreData>;
  const fortuneDatasets = {} as Record<ConcreteVersionKey, FortuneData>;
  const searchArtifacts = {} as Record<
    ConcreteVersionKey,
    CatalogSearchVersionArtifacts
  >;
  const termSummaryFiles = {} as Record<ConcreteVersionKey, TermSummaryFile>;
  const searchPinyinDictionary = readCatalogSearchPinyinDictionary(
    searchPinyinDictionaryPath,
  );

  for (const version of REGISTERED_VERSION_KEYS) {
    const extractionConfig = extractionConfigs[version];
    const overlays = resolveCharacterOverlaysForVersion({}, manualOverlays, version);
    const data = buildCharacterData(
      sources[version],
      generatedAt,
      overlays,
      version,
      manualOverlays.textReplacements,
      extractionConfig,
    );
    const loreData = buildLoreData(
      sources[version],
      generatedAt,
      version,
      extractionConfig,
    );
    const sourceImages: SourceImageDomains = {
      character: resolveSourceImageCharacterNames(
        discoveredSourceImages[version].character,
        data.characters,
        `${version} character source images`,
      ),
      sect: resolveSourceImageLoreTitles(
        discoveredSourceImages[version].sect,
        loreData.entries,
        `${version} sect source images`,
      ),
    };
    const imageProjection = applyImageAssetManifest(
      data,
      loreData,
      sourceImages,
      imageAssetManifest,
    );
    datasets[version] = imageProjection.characters;
    loreDatasets[version] = imageProjection.lore;
    fortuneDatasets[version] = buildFortuneData(sources[version], generatedAt, version);
    const termSummaryPath = termSummaryOutputPath(packageRoot, version);
    // A staging build of a series without summaries yet starts from an empty file.
    const termSummaryFile: TermSummaryFile = options?.termSummaries === 'unchecked' && !fs.existsSync(termSummaryPath)
      ? {
          version,
          promptVersion: TERM_SUMMARY_PROMPT_VERSION,
          maxSummaryChars: MAX_TERM_SUMMARY_CHARS,
          generatedAt: datasets[version].generatedAt,
          records: {},
        }
      : readTermSummaryFile(termSummaryPath);
    const termIndex = buildTermIndex({
      version,
      generatedAt: datasets[version].generatedAt,
      ...CATALOG_TERM_INDEX_ORIGINS,
      characters: datasets[version].characters,
      loreEntries: loreDatasets[version].entries,
    });
    if (options?.termSummaries !== 'unchecked') {
      validateTermSummaryFile({
        version,
        file: termSummaryFile,
        records: termIndex.records,
        characters: datasets[version].characters,
        loreEntries: loreDatasets[version].entries,
      });
    }
    termSummaryFiles[version] = termSummaryFile;
    const projection = buildCatalogSearchProjection({
      characters: datasets[version],
      lore: loreDatasets[version],
      fortunes: fortuneDatasets[version],
      dictionary: searchPinyinDictionary,
    });
    searchArtifacts[version] = await buildCatalogSearchVersionArtifacts({
      sourceVersion: version,
      generatedAt: datasets[version].generatedAt,
      projection,
    });
  }

  const applauseCharacterRegistry = validateApplauseCharacterRegistry(
    applauseCharacterRegistryCodec.encode({ characters: [...APPLAUSE_CHARACTERS] }),
    datasets,
  );
  const publishedApplauseCharacterIds = new Set(PUBLISHED_VERSION_KEYS.flatMap((version) => (
    datasets[version].characters.map(({ id }) => id)
  )));
  const applauseCharacterRegistryOutputPath = paths.applauseRegistry();
  writeJsonFile(
    applauseCharacterRegistryOutputPath,
    publicApplauseCharacterRegistryCodec.encode(
      buildPublicApplauseCharacterRegistry(applauseCharacterRegistry, publishedApplauseCharacterIds),
    ),
  );
  console.log(`[applause-registry] wrote ${path.relative(monorepoRoot, applauseCharacterRegistryOutputPath)}`);
  removePublicDataArtifacts(paths);

  const generatedCatalogRoot = paths.generatedCatalogRoot();
  fs.rmSync(generatedCatalogRoot, { recursive: true, force: true });

  for (const version of REGISTERED_VERSION_KEYS) {
    const overlays = resolveCharacterOverlaysForVersion({}, manualOverlays, version);
    writeDataset(paths, version, datasets[version], Object.keys(overlays).length);
    writeLoreDataset(paths, version, loreDatasets[version]);
    writeFortuneDataset(paths, version, fortuneDatasets[version]);
    writeJsonFile(paths.termSummary(version), encodeTermSummaryFile(termSummaryFiles[version]));
    writeCatalogSearchArtifacts(paths, version, searchArtifacts[version]);
  }

  writeDatasetIndexManifest(paths, datasets);
  writeDatasetManifest(paths, datasets, loreDatasets);
  writeCatalogSearchGeneratedModules(paths, searchArtifacts);
  writeChangelog(paths, datasets);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void buildCatalogData().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
