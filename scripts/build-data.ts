import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CONCRETE_VERSION_KEYS,
  LATEST_CONCRETE_VERSION,
  LATEST_VERSION_KEY,
  dataPathForVersion,
  resolveConcreteVersionKey,
  type ConcreteVersionKey,
  type VersionKey,
} from '../shared/version';
import {
  buildCharacterData,
  extractImageMapFromDeclaration,
  extractReferenceCharacterOverlays,
  parseVersionedCharacterOverlayMap,
  resolveCharacterOverlaysForVersion,
  type CharacterOverlayMap,
  type VersionedCharacterOverlayMap,
} from './data-cleaner';

const root = process.cwd();
const sourceJsonPaths = {
  v49: path.join(root, 'data/《道渊》4.9版本.json'),
  v50: path.join(root, 'data/《道渊》5.0版本.json'),
  v51: path.join(root, 'data/《道渊》5.1版本.json'),
} as const satisfies Record<ConcreteVersionKey, string>;
const referenceHtmlPath = path.join(root, 'html/道渊4.9人物小全.html');
const manualOverlayPath = path.join(root, 'data/character-overrides.json');
type ImageMap = Record<string, string>;
type ImageMapsByVersion = Record<ConcreteVersionKey, ImageMap>;

export function getSourcePathForVersion(version: ConcreteVersionKey): string {
  return sourceJsonPaths[version];
}

export function getOutputPathForVersion(version: VersionKey): string {
  return path.join(root, 'public', dataPathForVersion(version));
}

export function mergeImageMapsWithPriority(...maps: Array<Record<string, string>>): Record<string, string> {
  return Object.assign({}, ...maps);
}

export function imageMapsForVersion(
  version: ConcreteVersionKey,
  htmlImages49: ImageMap,
  mvuImages: ImageMapsByVersion,
): ImageMapsByVersion {
  return {
    v49: version === 'v49' ? mergeImageMapsWithPriority(htmlImages49, mvuImages.v49) : {},
    v50: version === 'v50' ? mvuImages.v50 : {},
    v51: version === 'v51' ? mvuImages.v51 : {},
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

function getMvuStatusScript(source: unknown): string {
  const scripts = (source as any)?.data?.extensions?.regex_scripts;
  if (!Array.isArray(scripts)) {
    throw new Error('Missing data.extensions.regex_scripts');
  }

  const script = scripts.find((item) => item?.scriptName === 'MVU状态栏');
  if (!script?.replaceString) {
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
  const relativePath = path.relative(root, pathname).replaceAll(path.sep, '/');

  try {
    return (
      execFileSync('git', ['-C', root, 'log', '-1', '--format=%cI', '--', relativePath], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim() || undefined
    );
  } catch {
    return undefined;
  }
}

function isGitTrackedSourceFile(pathname: string): boolean {
  const relativePath = path.relative(root, pathname).replaceAll(path.sep, '/');

  try {
    execFileSync('git', ['-C', root, 'ls-files', '--error-unmatch', relativePath], {
      stdio: ['ignore', 'ignore', 'ignore'],
    });
    return true;
  } catch {
    return false;
  }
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
    .map((pathname) => path.relative(root, pathname))
    .join(', ');
  console.warn(
    `Cannot determine deterministic generatedAt for ${missingPaths}. Using current time as fallback. Run in a git checkout with source history or set SOURCE_DATE_EPOCH.`,
  );
  return new Date();
}

function readOptionalVersionedCharacterOverlay(pathname: string): VersionedCharacterOverlayMap {
  if (!fs.existsSync(pathname)) return { all: {}, versions: {}, textReplacements: {} };
  return parseVersionedCharacterOverlayMap(readJson(pathname), path.relative(root, pathname));
}

function writeCharacterData(version: VersionKey, data: unknown) {
  const outputPath = getOutputPathForVersion(version);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

function logDataSummary(version: VersionKey, data: ReturnType<typeof buildCharacterData>, overlays: CharacterOverlayMap) {
  const missingRealm = data.characters.filter((item) => item.realmTier === '未知').map((item) => item.name);
  const missingGender = data.characters.filter((item) => item.gender === '未知').map((item) => item.name);
  const concreteVersion = resolveConcreteVersionKey(version);
  const missingImage = data.characters.filter((item) => !item.images[concreteVersion]).map((item) => item.name);

  console.log(`[data:${version}] source entries: ${data.stats.sourceEntries}`);
  console.log(`[data:${version}] characters: ${data.stats.characterCount}`);
  console.log(`[data:${version}] excluded entries: ${data.stats.excludedEntries}`);
  console.log(`[data:${version}] 4.9 images: ${data.stats.imageCount49}`);
  console.log(`[data:${version}] 5.0 images: ${data.stats.imageCount50}`);
  console.log(`[data:${version}] 5.1 images: ${data.stats.imageCount51}`);
  console.log(`[data:${version}] overlay entries: ${Object.keys(overlays).length}`);
  console.log(`[data:${version}] missing gender (${missingGender.length}): ${missingGender.join('、') || 'none'}`);
  console.log(`[data:${version}] missing realm (${missingRealm.length}): ${missingRealm.join('、') || 'none'}`);
  console.log(`[data:${version}] missing image (${missingImage.length}): ${missingImage.join('、') || 'none'}`);
  console.log(`[data:${version}] wrote ${path.relative(root, getOutputPathForVersion(version))}`);
}

function main() {
  const sources = Object.fromEntries(
    CONCRETE_VERSION_KEYS.map((version) => [version, readJson(sourceJsonPaths[version])]),
  ) as Record<ConcreteVersionKey, unknown>;
  const html = fs.readFileSync(referenceHtmlPath, 'utf8');
  const htmlImages49 = extractImageMapFromDeclaration(html, 'characters');
  const mvuImages = Object.fromEntries(
    CONCRETE_VERSION_KEYS.map((version) => {
      const script = getMvuStatusScript(sources[version]);
      return [version, extractImageMapFromDeclaration(script, 'charPortraits')];
    }),
  ) as ImageMapsByVersion;
  const referenceOverlays = extractReferenceCharacterOverlays(html);
  const manualOverlays = readOptionalVersionedCharacterOverlay(manualOverlayPath);
  const generatedAtSourceFiles = [
    ...CONCRETE_VERSION_KEYS.map((version) => sourceJsonPaths[version]),
    referenceHtmlPath,
    ...(fs.existsSync(manualOverlayPath) && isGitTrackedSourceFile(manualOverlayPath) ? [manualOverlayPath] : []),
  ];
  const generatedAt = getGeneratedAtForSourceFiles(generatedAtSourceFiles);

  for (const version of CONCRETE_VERSION_KEYS) {
    const imageMaps = imageMapsForVersion(version, htmlImages49, mvuImages);
    const overlays = scopeOverlayImagesToVersion(resolveCharacterOverlaysForVersion(referenceOverlays, manualOverlays, version), version);
    const data = buildCharacterData(sources[version], imageMaps, generatedAt, overlays, version, manualOverlays.textReplacements);
    writeCharacterData(version, data);
    logDataSummary(version, data, overlays);
  }

  const latestVersion = LATEST_CONCRETE_VERSION;
  const latestImageMaps = imageMapsForVersion(latestVersion, htmlImages49, mvuImages);
  const latestOverlays = scopeOverlayImagesToVersion(
    resolveCharacterOverlaysForVersion(referenceOverlays, manualOverlays, latestVersion),
    latestVersion,
  );
  const latestData = buildCharacterData(
    sources[latestVersion],
    latestImageMaps,
    generatedAt,
    latestOverlays,
    LATEST_VERSION_KEY,
    manualOverlays.textReplacements,
  );
  writeCharacterData(LATEST_VERSION_KEY, latestData);
  logDataSummary(LATEST_VERSION_KEY, latestData, latestOverlays);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
