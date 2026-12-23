import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import { regexEntrySchemaV1 } from '@daoyuan/domain/entry-content/kind-content';
import { parseOpeningFixtureManifest, type OpeningFixtureManifest } from '../src/opening-fixture-testing';

// Scripts produces this disposable fixture through its CLI. Browser acceptance
// consumes its JSON and selected artifact bytes, without loading delivery or build code.
export async function loadFixtureManifest(manifestPath: string): Promise<OpeningFixtureManifest> {
  const artifactDirectory = process.env.CHARACTER_CREATOR_ARTIFACT_DIR;
  if (!artifactDirectory) throw new Error('Set CHARACTER_CREATOR_ARTIFACT_DIR to the compiled creator artifact directory.');
  const fixture = parseOpeningFixtureManifest(await readFile(manifestPath, 'utf8'), realpathSync);
  const [rawRegex, rawSeededRegex] = await Promise.all([
    readFile(path.join(artifactDirectory, 'character-creator.regex.json'), 'utf8'),
    readFile(path.join(fixture.root, 'compiled-regex.json'), 'utf8'),
  ]);
  const regex = regexEntrySchemaV1.parse(JSON.parse(rawRegex));
  const seededRegex = regexEntrySchemaV1.parse(JSON.parse(rawSeededRegex));
  if (!canonicalJsonEquals(regex, seededRegex)) {
    throw new Error('The isolated Tavern fixture does not contain the selected creator artifact. Reseed it with CHARACTER_CREATOR_ARTIFACT_DIR/character-creator.regex.json.');
  }
  return fixture;
}
