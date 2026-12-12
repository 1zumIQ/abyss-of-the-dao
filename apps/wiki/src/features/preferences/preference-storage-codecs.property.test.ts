import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { REGISTERED_VERSION_KEYS } from '@daoyuan/content/versioning';
import { builtinWikiEntryId, workshopWikiEntryId, type WikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import {
  favoriteListStorageCodec,
  imagePreferencesStorageCodec,
  portraitStorageCodec,
  versionStorageCodec,
} from './preference-storage-codecs';
import { readCookieValue } from './preferences';

const entryId: fc.Arbitrary<WikiEntryId> = fc.oneof(
  fc.integer({ min: 0, max: 999_999_999 }).map(builtinWikiEntryId),
  fc.uuid({ version: 4 }).map(workshopWikiEntryId),
);

describe('Wiki preference storage', () => {
  it('reads back the favorites it writes, each once in first-saved order', () => {
    fc.assert(
      fc.property(fc.array(fc.oneof(entryId, fc.constantFrom(builtinWikiEntryId(0), builtinWikiEntryId(1))), { maxLength: 12 }), (favorites) => {
        const decoded = favoriteListStorageCodec.decodeJson(favoriteListStorageCodec.encodeJson(favorites));
        expect(decoded.data).toEqual([...new Set(favorites)]);
      }),
      { numRuns: 200, seed: 20261225 },
    );
  });

  it('reads back every version, portrait and image preference it writes', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...REGISTERED_VERSION_KEYS),
        fc.record({ female: fc.boolean(), special: fc.boolean() }),
        fc.record({ nai: fc.boolean(), real: fc.boolean() }),
        (version, portrait, images) => {
          expect(versionStorageCodec.decodeJson(versionStorageCodec.encodeJson(version)).data).toBe(version);
          expect(portraitStorageCodec.decodeJson(portraitStorageCodec.encodeJson(portrait)).data).toEqual(portrait);
          expect(imagePreferencesStorageCodec.decodeJson(imagePreferencesStorageCodec.encodeJson(images)).data).toEqual(images);
        },
      ),
      { numRuns: 100, seed: 20261226 },
    );
  });

  it('rejects or accepts any stored JSON without throwing', () => {
    fc.assert(
      fc.property(fc.oneof(fc.json(), fc.string()), (raw) => {
        for (const codec of [favoriteListStorageCodec, versionStorageCodec, portraitStorageCodec, imagePreferencesStorageCodec]) {
          expect(() => codec.safeDecodeJson(raw)).not.toThrow();
        }
      }),
      { numRuns: 300, seed: 20261227 },
    );
  });

  it('reads the named cookie wherever it sits, never one whose name it only prefixes', () => {
    const cookieName = fc.constantFrom('default-portrait', 'default-portrait-x', 'x-default-portrait', 'default', 'other');
    const cookieValue = fc.string({ maxLength: 6 }).map((value) => value.replace(/[;\s]/gu, ''));
    fc.assert(
      fc.property(fc.array(fc.tuple(cookieName, cookieValue), { maxLength: 6 }), fc.constantFrom(';', '; ', ' ;  '), (pairs, separator) => {
        const cookieString = pairs.map(([name, value]) => `${name}=${value}`).join(separator);
        expect(readCookieValue('default-portrait', cookieString))
          .toBe(pairs.find(([name]) => name === 'default-portrait')?.[1]);
      }),
      { numRuns: 200, seed: 20261228 },
    );
  });
});
