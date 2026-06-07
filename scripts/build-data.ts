import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCharacterData, extractImageMapFromDeclaration } from './data-cleaner';

const root = process.cwd();
const sourceJsonPath = path.join(root, 'data/《道渊》5.0版本.json');
const referenceHtmlPath = path.join(root, 'html/道渊4.9人物小全.html');
const outputPath = path.join(root, 'public/data.json');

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
  throw new Error(
    `Cannot determine deterministic generatedAt for ${missingPaths}. Run in a git checkout with source history or set SOURCE_DATE_EPOCH.`,
  );
}

function main() {
  const source = readJson(sourceJsonPath);
  const html = fs.readFileSync(referenceHtmlPath, 'utf8');
  const mvuStatusScript = getMvuStatusScript(source);
  const images49 = extractImageMapFromDeclaration(html, 'characters');
  const images50 = extractImageMapFromDeclaration(mvuStatusScript, 'charPortraits');
  const generatedAt = getGeneratedAtForSourceFiles([sourceJsonPath, referenceHtmlPath]);
  const data = buildCharacterData(source, images49, images50, generatedAt);

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');

  const missingRealm = data.characters.filter((item) => item.realmTier === '未知').map((item) => item.name);
  const missingImage = data.characters.filter((item) => !item.images.v49 && !item.images.v50).map((item) => item.name);

  console.log(`[data] source entries: ${data.stats.sourceEntries}`);
  console.log(`[data] characters: ${data.stats.characterCount}`);
  console.log(`[data] excluded entries: ${data.stats.excludedEntries}`);
  console.log(`[data] 4.9 images: ${data.stats.imageCount49}`);
  console.log(`[data] 5.0 images: ${data.stats.imageCount50}`);
  console.log(`[data] missing realm (${missingRealm.length}): ${missingRealm.join('、') || 'none'}`);
  console.log(`[data] missing image (${missingImage.length}): ${missingImage.join('、') || 'none'}`);
  console.log(`[data] wrote ${path.relative(root, outputPath)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
