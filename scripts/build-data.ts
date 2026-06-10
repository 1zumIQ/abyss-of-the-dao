import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildCharacterData,
  extractImageMapFromDeclaration,
  extractReferenceCharacterOverlays,
  mergeCharacterOverlayMaps,
  parseCharacterOverlayMap,
  type CharacterOverlayMap,
} from './data-cleaner';

const root = process.cwd();
const sourceJsonPath = path.join(root, 'data/《道渊》5.1版本.json');
const source50JsonPath = path.join(root, 'data/《道渊》5.0版本.json');
const referenceHtmlPath = path.join(root, 'html/道渊4.9人物小全.html');
const manualOverlayPath = path.join(root, 'data/character-overrides.json');
const outputPath = path.join(root, 'public/data.json');

function readJson(pathname: string): unknown {
  return JSON.parse(fs.readFileSync(pathname, 'utf8')) as unknown;
}

function readOptionalCharacterOverlay(pathname: string): CharacterOverlayMap {
  if (!fs.existsSync(pathname)) return {};
  return parseCharacterOverlayMap(readJson(pathname), path.relative(root, pathname));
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

function main() {
  const source = readJson(sourceJsonPath);
  const source50 = readJson(source50JsonPath);
  const html = fs.readFileSync(referenceHtmlPath, 'utf8');
  const mvuStatusScript = getMvuStatusScript(source);
  const mvuStatus50Script = getMvuStatusScript(source50);
  const images49 = extractImageMapFromDeclaration(html, 'characters');
  const images50 = extractImageMapFromDeclaration(mvuStatus50Script, 'charPortraits');
  const images51 = extractImageMapFromDeclaration(mvuStatusScript, 'charPortraits');
  const referenceOverlays = extractReferenceCharacterOverlays(html);
  const manualOverlays = readOptionalCharacterOverlay(manualOverlayPath);
  const overlays = mergeCharacterOverlayMaps(referenceOverlays, manualOverlays);
  const generatedAtSourceFiles = [
    sourceJsonPath,
    source50JsonPath,
    referenceHtmlPath,
    ...(fs.existsSync(manualOverlayPath) && isGitTrackedSourceFile(manualOverlayPath) ? [manualOverlayPath] : []),
  ];
  const generatedAt = getGeneratedAtForSourceFiles(generatedAtSourceFiles);
  const data = buildCharacterData(source, images49, images50, generatedAt, overlays, '5.1', images51);

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');

  const missingRealm = data.characters.filter((item) => item.realmTier === '未知').map((item) => item.name);
  const missingGender = data.characters.filter((item) => item.gender === '未知').map((item) => item.name);
  const missingImage = data.characters.filter((item) => !item.images.v49 && !item.images.v50 && !item.images.v51).map((item) => item.name);

  console.log(`[data] source entries: ${data.stats.sourceEntries}`);
  console.log(`[data] characters: ${data.stats.characterCount}`);
  console.log(`[data] excluded entries: ${data.stats.excludedEntries}`);
  console.log(`[data] 4.9 images: ${data.stats.imageCount49}`);
  console.log(`[data] 5.0 images: ${data.stats.imageCount50}`);
  console.log(`[data] 5.1 images: ${data.stats.imageCount51}`);
  console.log(`[data] overlay entries: ${Object.keys(overlays).length}`);
  console.log(`[data] missing gender (${missingGender.length}): ${missingGender.join('、') || 'none'}`);
  console.log(`[data] missing realm (${missingRealm.length}): ${missingRealm.join('、') || 'none'}`);
  console.log(`[data] missing image (${missingImage.length}): ${missingImage.join('、') || 'none'}`);
  console.log(`[data] wrote ${path.relative(root, outputPath)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
