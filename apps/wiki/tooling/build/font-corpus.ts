/**
 * Prints the text the shared web fonts are sliced by, as ordered tiers. A tier is the text one surface shows,
 * so the slices that hold it are the only ones that surface downloads. A character belongs to the first tier
 * that shows it; within a tier the most widely used characters come first.
 *
 * `packages/ui/tooling/fonts/slice_fonts.py` consumes this. See "Web fonts" in docs/architecture/design-system.md.
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { characterCardSummary } from '@daoyuan/content/character/domain';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/content/versioning';
import { datasetCharacterCodec, datasetLoreIndexCodec } from '@daoyuan/data/artifacts';
import { catalogDataPath, monorepoRoot } from '@daoyuan/data/paths';

import { messages } from '../../src/app/composition/route-messages';

/** A character set as one string, for each family. */
type Tier = Readonly<{ name: string; sans: string; serif: string }>;

const catalog = catalogDataPath('generated', 'catalog');

function jsonFiles(directory: string): string[] {
  return readdirSync(directory, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.json'))
    .map((file) => join(directory, file));
}

const readText = (file: string) => readFileSync(file, 'utf8');
const readJson = (file: string): unknown => JSON.parse(readText(file));

/** Component and message sources: their Chinese copy and marks are interface text. */
const sourceTexts = (...paths: readonly string[]) => execFileSync('git', ['ls-files', '--', ...paths], {
  cwd: monorepoRoot, encoding: 'utf8',
}).split('\n')
  .filter((file) => /(?<!\.test)\.tsx?$/u.test(file))
  .map((file) => readText(join(monorepoRoot, file)));

/** Distinct characters beyond ASCII, the most widely used first; ties keep code point order. */
function ranked(texts: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const text of texts) {
    for (const character of new Set(text.match(/\P{ASCII}/gu))) counts.set(character, (counts.get(character) ?? 0) + 1);
  }
  return [...counts]
    .sort(([left, leftCount], [right, rightCount]) => rightCount - leftCount || left.codePointAt(0)! - right.codePointAt(0)!)
    .map(([character]) => character)
    .join('');
}

const versionFiles = (kind: string) => PUBLISHED_VERSION_KEYS.flatMap((version) => jsonFiles(join(catalog, version, kind)));
const characters = versionFiles('characters').map((file) => (
  datasetCharacterCodec.decode(readJson(file)).data.character
));
const fortunes = versionFiles('fortunes').map(readText);
const loreTitles = ranked(PUBLISHED_VERSION_KEYS.flatMap((version) => (
  datasetLoreIndexCodec.decode(readJson(join(catalog, version, 'lore/index.json'))).data.entries
    .flatMap(({ category, title }) => [category, title])
)));
const everything = ranked([
  ...versionFiles('characters').map(readText),
  ...versionFiles('lore').map(readText),
  ...fortunes,
  readText(join(catalog, 'changelog.json')),
  ...sourceTexts('packages/*/src', 'apps/*/src'),
]);

const tiers: readonly Tier[] = [
  {
    name: 'gallery',
    sans: ranked([
      ...characters.flatMap((character) => [
        character.affiliation, ...(character.affiliations ?? []), character.world, character.realm, character.realmTier,
        characterCardSummary(character),
      ]),
      ...sourceTexts(
        'packages/ui/src', 'packages/applause/src/ui', 'apps/wiki/src/shared', 'apps/wiki/src/features/gallery',
        'apps/wiki/src/app/composition',
      ),
    ]),
    serif: ranked([...characters.map(({ name }) => name), messages.zh.siteBrand]),
  },
  { name: 'lore', sans: loreTitles, serif: loreTitles },
  { name: 'fortune', sans: '', serif: ranked(fortunes) },
  { name: 'common', sans: everything, serif: everything },
];

process.stdout.write(`${JSON.stringify(tiers)}\n`);
