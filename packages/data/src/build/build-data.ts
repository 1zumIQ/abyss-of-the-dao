import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  REGISTERED_VERSION_KEYS,
  PUBLISHED_VERSION_KEYS,
  type ConcreteVersionKey,
  VERSION_LABELS,
} from '@daoyuan/content/versioning';
import {
  characterPortraitAssetsFor,
  characterPrimaryPortraitFor,
  type CharacterData,
} from '@daoyuan/content/character/domain';
import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import type { ManagedImage } from '@daoyuan/content/images';
import { APPLAUSE_CHARACTERS } from '@daoyuan/content/character/registry';
import { CATALOG_SEARCH_SCOPES } from '@daoyuan/content/search/keys';
import { CATALOG_SEARCH_ARTIFACT_KINDS } from '@daoyuan/search/resource';
import type { FortuneData } from '@daoyuan/content/fortune/domain';
import type { LoreData } from '@daoyuan/content/lore/domain';
import { buildSearchText } from '@daoyuan/search/substring';
import { buildTermIndex } from '@daoyuan/content/terms/index';
import { extractCatalogVersion, readCharacterOverlays } from './catalog-extraction';
import type { ExtractedCharacterData } from './data-cleaner';
import {
  catalogInputPath,
  catalogDataPackageRoot,
  catalogSeriesPath,
  generatedCatalogPath,
  monorepoRoot,
} from '@daoyuan/data/paths';
import {
  getGeneratedAtForSourceFiles,
  catalogVersionSourceInputs,
} from '@daoyuan/data/catalog-sources';
import { buildFortuneData } from './fortune-extractor';
import {
  buildCatalogSearchProjection,
  buildCatalogSearchVersionArtifacts,
  readCatalogSearchPinyinDictionary,
  type CatalogSearchVersionArtifacts,
} from './catalog-search-artifacts';
import {
  IMAGE_ASSET_MANIFEST_PATH,
  readImageAssetManifest,
  createImageProfileFingerprint,
  usageKey,
  type ImageAssetManifest,
  type ImageAssetManifestEntry,
} from '@daoyuan/data/image-manifest';
import {
  flattenSourceImageDomains,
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
  readCanonicalTermSummaryFile,
  validateTermSummaryFile,
} from '@daoyuan/data/term-summaries';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { fork, runPromise } from '@daoyuan/effect-kit/run';

/** Artifact destinations for one build run; tests pass an isolated output root. */
type BuildPaths = Readonly<{
  datasetIndex(version: ConcreteVersionKey): string;
  datasetCharacter(version: ConcreteVersionKey, id: number): string;
  loreIndex(version: ConcreteVersionKey): string;
  loreFile(version: ConcreteVersionKey, id: number): string;
  fortuneIndex(version: ConcreteVersionKey): string;
  searchArtifact(version: ConcreteVersionKey, filename: string): string;
  searchRevisions(): string;
  applauseRegistry(): string;
  generatedCatalogRoot(): string;
  publicDataRoot(): string;
}>;

function createBuildPaths(outputRoot: string): BuildPaths {
  const inGenerated = (...segments: string[]) => (
    path.join(outputRoot, 'generated', ...segments)
  );
  const inCatalog = (...segments: string[]) => generatedCatalogPath(outputRoot, ...segments);

  return {
    datasetIndex: (version) => inCatalog(version, 'index.json'),
    datasetCharacter: (version, id) => inCatalog(version, 'characters', `${id}.json`),
    loreIndex: (version) => inCatalog(version, 'lore', 'index.json'),
    loreFile: (version, id) => inCatalog(version, 'lore', `${id}.json`),
    fortuneIndex: (version) => inCatalog(version, 'fortunes', 'index.json'),
    searchArtifact: (version, filename) => inCatalog(version, 'search', filename),
    searchRevisions: () => inCatalog('search-revisions.ts'),
    applauseRegistry: () => inGenerated('public', 'applause-character-registry.json'),
    generatedCatalogRoot: () => inCatalog(),
    publicDataRoot: () => inGenerated('public', 'data'),
  };
}

const defaultPaths = createBuildPaths(
  process.env.DATASET_OUTPUT_ROOT
    ? path.resolve(process.env.DATASET_OUTPUT_ROOT)
    : catalogDataPackageRoot,
);

function isGitTrackedSourceFile(pathname: string): boolean {
  try {
    execFileSync('git', ['-C', monorepoRoot, 'ls-files', '--error-unmatch', '--', pathname], {
      stdio: ['ignore', 'ignore', 'ignore'],
    });
    return true;
  } catch {
    // Git exits with an error for an untracked file, and without a repository nothing is tracked.
    return false;
  }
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

function buildManifestUsageIndex(
  manifest: ImageAssetManifest,
) {
  const byVersion = new Map<ConcreteVersionKey, Map<string, ImageAssetManifestEntry>>();
  for (const entry of Object.values(manifest.entries)) {
    for (const usage of entry.usages) {
      let entries = byVersion.get(usage.version);
      if (!entries) {
        entries = new Map();
        byVersion.set(usage.version, entries);
      }
      entries.set(usageKey(usage), entry);
    }
  }
  return byVersion;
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
  usageIndex?: ReturnType<typeof buildManifestUsageIndex>,
): ManagedImageProjector {
  const expectedProfile = createImageProfileFingerprint();
  if (manifest.profileFingerprint !== expectedProfile) {
    throw new Error(
      `Image Manifest profile is stale: expected ${expectedProfile}, got ${
        manifest.profileFingerprint
      }`,
    );
  }

  const entries = (usageIndex ?? buildManifestUsageIndex(manifest)).get(version);
  const sourceEntries = flattenSourceImageDomains(version, sourceImages);
  const expectedUsageKeys = new Set(sourceEntries.map(usageKey));
  for (const key of entries?.keys() ?? []) {
    if (!expectedUsageKeys.has(key)) {
      throw new Error(`Image Manifest contains stale usage: ${key}`);
    }
  }

  return (entityType, name, index, sourceImage) => {
    const key = usageKey({ version, name, index });
    const manifestEntry = entries?.get(key);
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
): CharacterData {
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
        (character) => characterPortraitAssetsFor(character).length === 0,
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
  usageIndex?: ReturnType<typeof buildManifestUsageIndex>,
): Readonly<{ characters: CharacterData; lore: LoreData }> {
  if (characterData.sourceVersion !== loreData.sourceVersion) {
    throw new Error('Character and Lore image projections must use the same source version');
  }
  const projector = createManagedImageProjector(
    characterData.sourceVersion,
    sourceImages,
    manifest,
    usageIndex,
  );
  return {
    characters: projectCharacterImages(characterData, sourceImages.character, projector),
    lore: projectLoreImages(loreData, sourceImages.sect, projector),
  };
}

function writeDataset(
  paths: BuildPaths,
  version: ConcreteVersionKey,
  data: CharacterData,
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
    .filter((item) => characterPortraitAssetsFor(item).length === 0)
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

function writeFortuneDataset(paths: BuildPaths, data: FortuneData) {
  const { sourceVersion: version } = data;
  writeJsonFile(paths.fortuneIndex(version), datasetFortuneIndexCodec.encode(data));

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
  for (const scope of CATALOG_SEARCH_SCOPES) {
    for (const kind of CATALOG_SEARCH_ARTIFACT_KINDS) {
      writeCanonicalJsonFile(
        paths.searchArtifact(version, `${scope}.${kind}.json`),
        artifacts.scopes[scope][kind].bytes,
      );
    }
  }
}

function writeCatalogSearchRevisions(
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

function changelogCharacter(character: CharacterRecord) {
  return {
    name: character.name,
    gender: character.gender,
    realm: character.realm,
    realmTier: character.realmTier,
    affiliation: character.affiliation,
    portrait: changelogPortraitFor(character),
  };
}

/** Each version's changes since the one before it; the first version adds every character. */
export function buildChangelog(datasets: Record<ConcreteVersionKey, CharacterData>): CatalogChangelogArtifactEntry[] {
  const changelog: CatalogChangelogArtifactEntry[] = [];

  for (let i = 0; i < REGISTERED_VERSION_KEYS.length; i++) {
    const version = REGISTERED_VERSION_KEYS[i];
    const label = VERSION_LABELS[version];
    const currentChars = datasets[version].characters;

    const prevChars = i === 0 ? [] : datasets[REGISTERED_VERSION_KEYS[i - 1]].characters;

    const currentMap = new Map(currentChars.map((c) => [c.name, c]));
    const prevMap = new Map(prevChars.map((c) => [c.name, c]));

    const added = currentChars
      .filter((c) => !prevMap.has(c.name))
      .map(changelogCharacter);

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
          ...changelogCharacter(c),
          image: hasImageChange
            ? {
                oldPortrait: changelogPortraitFor(prevChar),
                newPortrait: changelogPortraitFor(c),
              }
            : undefined,
          settings,
          textUpdatedFields,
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
    ...REGISTERED_VERSION_KEYS.flatMap(catalogVersionSourceInputs),
    ...[
      catalogInputPath('character-overrides.json'),
      IMAGE_ASSET_MANIFEST_PATH,
      catalogInputPath('extraction-settings.json'),
    ].filter((pathname) => fs.existsSync(pathname) && isGitTrackedSourceFile(pathname)),
  ];
}

export function buildCatalogData(options?: BuildCatalogDataOptions) {
  return runPromise(Effect.gen(function* () {
    const paths = options?.outputRoot === undefined
      ? defaultPaths
      : createBuildPaths(path.resolve(options.outputRoot));
    const manualOverlays = readCharacterOverlays();
    const imageAssetManifest = readImageAssetManifest();
    const manifestUsageIndex = buildManifestUsageIndex(imageAssetManifest);
    const generatedAt = getGeneratedAtForSourceFiles(catalogTimestampInputs());
    const datasets = {} as Record<ConcreteVersionKey, CharacterData>;
    const loreDatasets = {} as Record<ConcreteVersionKey, LoreData>;
    const fortuneDatasets = {} as Record<ConcreteVersionKey, FortuneData>;
    const overlayCounts = {} as Record<ConcreteVersionKey, number>;
    const searchArtifacts = {} as Record<
      ConcreteVersionKey,
      CatalogSearchVersionArtifacts
    >;
    const searchPinyinDictionary = readCatalogSearchPinyinDictionary(
      catalogInputPath('search-pinyin-dictionary.json'),
    );

    for (const version of REGISTERED_VERSION_KEYS) {
      const extracted = extractCatalogVersion(version, manualOverlays, generatedAt);
      overlayCounts[version] = extracted.overlayCount;
      const imageProjection = applyImageAssetManifest(
        extracted.characters,
        extracted.lore,
        extracted.sourceImages,
        imageAssetManifest,
        manifestUsageIndex,
      );
      datasets[version] = imageProjection.characters;
      loreDatasets[version] = imageProjection.lore;
      fortuneDatasets[version] = buildFortuneData(extracted.source, generatedAt, version);
      if (options?.termSummaries !== 'unchecked') {
        validateTermSummaryFile({
          version,
          // Wiki Datasets publish this file's bytes as they are.
          file: readCanonicalTermSummaryFile(catalogSeriesPath(version, 'term-summaries.json')),
          records: buildTermIndex({
            version,
            generatedAt: datasets[version].generatedAt,
            ...CATALOG_TERM_INDEX_ORIGINS,
            characters: datasets[version].characters,
            loreEntries: loreDatasets[version].entries,
          }).records,
          characters: datasets[version].characters,
          loreEntries: loreDatasets[version].entries,
        });
      }
      const projection = buildCatalogSearchProjection({
        characters: datasets[version],
        lore: loreDatasets[version],
        fortunes: fortuneDatasets[version],
        dictionary: searchPinyinDictionary,
      });
      searchArtifacts[version] = yield* buildCatalogSearchVersionArtifacts({
        sourceVersion: version,
        generatedAt: datasets[version].generatedAt,
        projection,
      });
    }

    validateApplauseCharacterRegistry(APPLAUSE_CHARACTERS, datasets);
    const publishedApplauseCharacterIds = new Set(PUBLISHED_VERSION_KEYS.flatMap((version) => (
      datasets[version].characters.map(({ id }) => id)
    )));
    const applauseCharacterRegistryOutputPath = paths.applauseRegistry();
    writeJsonFile(
      applauseCharacterRegistryOutputPath,
      publicApplauseCharacterRegistryCodec.encode(
        buildPublicApplauseCharacterRegistry(APPLAUSE_CHARACTERS, publishedApplauseCharacterIds),
      ),
    );
    console.log(`[applause-registry] wrote ${path.relative(monorepoRoot, applauseCharacterRegistryOutputPath)}`);
    removePublicDataArtifacts(paths);

    const generatedCatalogRoot = paths.generatedCatalogRoot();
    fs.rmSync(generatedCatalogRoot, { recursive: true, force: true });

    for (const version of REGISTERED_VERSION_KEYS) {
      writeDataset(paths, version, datasets[version], overlayCounts[version]);
      writeLoreDataset(paths, version, loreDatasets[version]);
      writeFortuneDataset(paths, fortuneDatasets[version]);
      writeCatalogSearchArtifacts(paths, version, searchArtifacts[version]);
    }

    writeCatalogSearchRevisions(paths, searchArtifacts);
    writeChangelog(paths, datasets);
  }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  fork(portStep(() => buildCatalogData()).pipe(
    Effect.catch((error) => Effect.sync(() => {
      console.error(error);
      process.exitCode = 1;
    })),
  ));
}
