import * as z from 'zod';
import { OPENING_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';

export const openingScenarioSchema = z.object({
  firstText: z.string().min(1), generatedFirstText: z.string().min(1), openingLocation: z.string().min(1),
});

/**
 * `fixture.json` of a disposable opening Tavern. Scripts prepares the fixture;
 * its host, seeding and both browser suites read the manifest through this schema.
 */
export const openingFixtureManifestSchema = z.object({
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
  scenario: openingScenarioSchema,
  /** The Tavern and Helper versions the fixture was prepared from; absent in fixtures created before it was recorded. */
  pinned: z.object({ tavern: z.string().min(1), helper: z.string().min(1) }).optional(),
});
export type OpeningFixtureManifest = z.infer<typeof openingFixtureManifestSchema>;

/** The basename prefix of every disposable fixture root. */
export const OPENING_FIXTURE_ROOT_PREFIX = 'daoyuan-opening-tavern-';

/**
 * Parses `fixture.json`, refusing one whose directories are not a disposable
 * fixture's. `realRoot` resolves the recorded root's symbolic links, so this
 * module needs no file access.
 */
export function parseOpeningFixtureManifest(source: string, realRoot: (root: string) => string): OpeningFixtureManifest {
  const fixture = openingFixtureManifestSchema.parse(JSON.parse(source));
  const directory = realRoot(fixture.root).split('/').at(-1);
  if (!directory?.startsWith(OPENING_FIXTURE_ROOT_PREFIX)
    || fixture.runtime !== `${fixture.root}/runtime`
    || fixture.data !== `${fixture.root}/data`) {
    throw new Error('Expected an isolated opening fixture.');
  }
  return fixture;
}
