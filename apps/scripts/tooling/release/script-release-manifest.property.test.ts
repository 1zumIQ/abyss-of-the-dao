// @vitest-environment node

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  LATEST_CACHE_CONTROL,
  SCRIPT_CHANNELS,
  SCRIPT_RELEASE_MANIFEST_SCHEMA_VERSION,
  createScriptReleaseManifest,
  decodeScriptReleaseManifestJson,
  serializeScriptReleaseManifest,
} from './script-release-manifest';

const tokenArb = fc.stringMatching(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,40}$/u);
const originArb = fc.tuple(fc.constantFrom('https', 'http'), fc.domain()).map(([scheme, host]) => `${scheme}://${host}`);
const releaseArb = fc.record({
  channel: fc.constantFrom(...SCRIPT_CHANNELS),
  releaseId: tokenArb,
  gitSha: tokenArb,
  generatedAt: fc.date({ min: new Date('2000-01-01T00:00:00Z'), max: new Date('2100-01-01T00:00:00Z'), noInvalidDate: true })
    .map((date) => date.toISOString()),
  assetOrigin: originArb,
  appOrigin: originArb,
});

/** Every historical latest cache policy, by the schema version that wrote it. */
const historicalLatestCacheControl: Readonly<Record<number, string>> = {
  1: 'public, max-age=60, s-maxage=300, stale-while-revalidate=86400',
  2: 'public, max-age=60, s-maxage=300, stale-while-revalidate=86400',
  3: 'public, max-age=0, must-revalidate, s-maxage=300',
  4: 'public, max-age=0, must-revalidate, s-maxage=300',
  5: LATEST_CACHE_CONTROL,
};

describe('Scripts release manifest', () => {
  it('for every combination of bundled widgets, decodes what it serializes or refuses Sentry without Workshop', () => {
    fc.assert(
      fc.property(releaseArb, (release) => {
        for (const includeApplause of [false, true]) {
          for (const includeWorkshop of [false, true]) {
            for (const includeWorkshopSentry of [false, true]) {
              const create = () => createScriptReleaseManifest({ ...release, includeApplause, includeWorkshop, includeWorkshopSentry });
              if (includeWorkshopSentry && !includeWorkshop) {
                expect(create).toThrow();
                continue;
              }
              const manifest = create();
              const decoded = decodeScriptReleaseManifestJson(serializeScriptReleaseManifest(manifest));
              expect(decoded).toEqual({ schemaVersion: SCRIPT_RELEASE_MANIFEST_SCHEMA_VERSION, data: manifest });
              expect(manifest.files.applause !== undefined).toBe(includeApplause);
              expect(manifest.files.workshop !== undefined).toBe(includeWorkshop);
            }
          }
        }
      }),
      { numRuns: 50, seed: 20261246 },
    );
  });

  it('for every historical schema version, reads a manifest with the current revalidating latest policy', () => {
    fc.assert(
      fc.property(releaseArb, (release) => {
        // Version 6 added only the optional Workshop Sentry file; older shapes omit it.
        const { files, ...rest } = createScriptReleaseManifest({ ...release, includeWorkshopSentry: false });
        for (const [schemaVersion, latest] of Object.entries(historicalLatestCacheControl)) {
          const data = { ...rest, files, cache: { ...rest.cache, latest } };
          const persisted = schemaVersion === '1' ? { schemaVersion: 1, ...data } : { schemaVersion: Number(schemaVersion), data };
          const decoded = decodeScriptReleaseManifestJson(JSON.stringify(persisted));
          expect(decoded.data.cache.latest, schemaVersion).toBe(LATEST_CACHE_CONTROL);
          expect(decoded.data).toEqual({ ...data, cache: { ...data.cache, latest: LATEST_CACHE_CONTROL } });
        }
      }),
      { numRuns: 50, seed: 20261247 },
    );
  });
});
