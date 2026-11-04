import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { OPENING_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { regexEntrySchemaV1 } from '@daoyuan/domain/entry-content/kind-content';

// Scripts produces this disposable fixture through its CLI. Browser acceptance
// consumes its JSON and selected artifact bytes, without loading delivery or build code.
const fixtureManifestSchema = z.object({
  kind: z.literal('daoyuan-opening-isolated-tavern'),
  root: z.string(), runtime: z.string(), data: z.string(), config: z.string(),
  url: z.string().regex(/^http:\/\/127\.0\.0\.1:\d{2,5}$/u),
  modelUrl: z.url().refine((value) => {
    const url = new URL(value);
    return url.protocol === 'http:' && url.hostname === '127.0.0.1' && url.pathname === '/v1';
  }),
  instanceId: z.uuid(),
  cards: z.array(z.object({
    version: z.enum(OPENING_CORE_VERSIONS), avatar: z.string().regex(/^opening-v\d+\.png$/u),
    name: z.string().min(1), primaryWorldbook: z.string().min(1),
  })).length(OPENING_CORE_VERSIONS.length),
  sharedWorldbook: z.literal('开局 E2E 共享原书'),
  scenario: z.object({
    firstText: z.string().min(1), generatedFirstText: z.string().min(1), openingLocation: z.string().min(1),
  }),
});
export type FixtureManifest = z.infer<typeof fixtureManifestSchema>;

export async function loadFixtureManifest(manifestPath: string): Promise<FixtureManifest> {
  const artifactDirectory = process.env.CHARACTER_CREATOR_ARTIFACT_DIR;
  if (!artifactDirectory) throw new Error('Set CHARACTER_CREATOR_ARTIFACT_DIR to the compiled creator artifact directory.');
  const fixture = fixtureManifestSchema.parse(JSON.parse(await readFile(manifestPath, 'utf8')));
  const resolved = await realpath(fixture.root);
  if (!path.basename(resolved).startsWith('daoyuan-opening-tavern-')
    || path.resolve(fixture.runtime) !== path.join(fixture.root, 'runtime')
    || path.resolve(fixture.data) !== path.join(fixture.root, 'data')) {
    throw new Error('Expected an isolated opening fixture.');
  }
  const [rawRegex, rawSeededRegex] = await Promise.all([
    readFile(path.join(artifactDirectory, 'character-creator.regex.json'), 'utf8'),
    readFile(path.join(fixture.root, 'compiled-regex.json'), 'utf8'),
  ]);
  const regex = regexEntrySchemaV1.parse(JSON.parse(rawRegex));
  const seededRegex = regexEntrySchemaV1.parse(JSON.parse(rawSeededRegex));
  if (canonicalizeJson(regex) !== canonicalizeJson(seededRegex)) {
    throw new Error('The isolated Tavern fixture does not contain the selected creator artifact. Reseed it with CHARACTER_CREATOR_ARTIFACT_DIR/character-creator.regex.json.');
  }
  return fixture;
}
