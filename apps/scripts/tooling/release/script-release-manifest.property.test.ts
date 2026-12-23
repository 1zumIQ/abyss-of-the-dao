// @vitest-environment node

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  SCRIPT_CHANNELS,
  SCRIPT_RELEASE_MANIFEST_SCHEMA_VERSION,
  createScriptReleaseManifest,
  decodeScriptReleaseManifestJson,
  serializeScriptReleaseManifest,
  type ScriptReleaseManifest,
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

describe('Scripts release manifest', () => {
  it('for every combination of bundled widgets, decodes what it serializes or refuses Sentry without Workshop', () => {
    fc.assert(
      fc.property(releaseArb, (release) => {
        for (const includeApplause of [false, true]) {
          for (const includeWorkshop of [false, true]) {
            for (const includeWorkshopSentry of [false, true]) {
              const complete = createScriptReleaseManifest(release);
              const manifest = {
                ...complete,
                files: Object.fromEntries(Object.entries(complete.files).filter(([name]) => (
                  name === 'workshopSentry' ? includeWorkshopSentry
                    : name.startsWith('applause') ? includeApplause
                      : name.startsWith('workshop') ? includeWorkshop : true
                ))) as ScriptReleaseManifest['files'],
              };
              if (includeWorkshopSentry && !includeWorkshop) {
                expect(() => serializeScriptReleaseManifest(manifest)).toThrow();
                continue;
              }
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
});
