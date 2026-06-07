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

export function getGeneratedAtForSourceFiles(pathnames: string[]): Date {
  if (pathnames.length === 0) {
    throw new Error('At least one source file is required');
  }

  const latestMtimeMs = Math.max(...pathnames.map((pathname) => fs.statSync(pathname).mtimeMs));
  return new Date(latestMtimeMs);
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
