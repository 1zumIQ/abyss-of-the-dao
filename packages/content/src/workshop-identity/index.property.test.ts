import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_DLC_PACKAGE_ID_PATTERN,
  WORKSHOP_MOD_PACKAGE_ID_PATTERN,
  WORKSHOP_PACKAGE_ID_PATTERN,
  decodeCanonicalWorkshopRouteSegment,
  isDerivedWorkshopPackageIdentity,
  isWorkshopPackageIdOfPublisher,
  workshopDlcPackageId,
  workshopModPackageId,
  workshopPackageLocalNameOf,
  workshopPackageNameOf,
  workshopPackageTypeOf,
  workshopPublisherIdOf,
} from './index';

const hex = (length: number) => fc.string({
  unit: fc.constantFrom(...'0123456789abcdef'),
  minLength: length,
  maxLength: length,
});
const publisherIdArb = fc.tuple(fc.integer({ min: 1, max: 10_000 }), hex(32))
  .map(([version, digest]) => `pub_v${version}_${digest}`);
const localNameArb = fc.stringMatching(/^[a-z][a-z0-9]{0,6}(?:_[a-z0-9]{1,4}){0,3}$/u);

describe('Workshop package IDs', () => {
  it('splits a composed MOD ID back into its type, publisher and local name', () => {
    fc.assert(
      fc.property(publisherIdArb, localNameArb, (publisherId, localName) => {
        const id = workshopModPackageId(publisherId, localName);
        expect(WORKSHOP_MOD_PACKAGE_ID_PATTERN.test(id)).toBe(true);
        expect(WORKSHOP_PACKAGE_ID_PATTERN.test(id)).toBe(true);
        expect(workshopPackageTypeOf(id)).toBe('mod');
        expect(workshopPackageNameOf(id)).toBe(`${publisherId}.${localName}`);
        expect(workshopPackageLocalNameOf(id)).toBe(localName);
        expect(workshopPublisherIdOf(id)).toBe(publisherId);
      }),
      { numRuns: 200, seed: 20261208 },
    );
  });

  it('splits a composed DLC ID back into its type and local name', () => {
    fc.assert(
      fc.property(localNameArb, (localName) => {
        const id = workshopDlcPackageId(localName);
        expect(WORKSHOP_DLC_PACKAGE_ID_PATTERN.test(id)).toBe(true);
        expect(WORKSHOP_PACKAGE_ID_PATTERN.test(id)).toBe(true);
        expect(workshopPackageTypeOf(id)).toBe('dlc');
        expect(workshopPackageLocalNameOf(id)).toBe(localName);
        expect(isDerivedWorkshopPackageIdentity({ type: 'dlc', id, name: workshopPackageNameOf(id) })).toBe(true);
      }),
      { numRuns: 200, seed: 20261209 },
    );
  });

  it('binds a MOD ID to exactly the publisher that composed it', () => {
    fc.assert(
      fc.property(publisherIdArb, publisherIdArb, localNameArb, (owner, other, localName) => {
        const id = workshopModPackageId(owner, localName);
        const name = workshopPackageNameOf(id);
        expect(isWorkshopPackageIdOfPublisher(id, owner)).toBe(true);
        expect(isDerivedWorkshopPackageIdentity({ type: 'mod', id, name, publisherId: owner })).toBe(true);
        expect(isWorkshopPackageIdOfPublisher(id, other)).toBe(other === owner);
        expect(isDerivedWorkshopPackageIdentity({ type: 'mod', id, name, publisherId: other })).toBe(other === owner);
      }),
      { numRuns: 200, seed: 20261210 },
    );
  });
});

describe('Workshop route segment decoding', () => {
  const wellFormedText = fc.string({ unit: 'grapheme', maxLength: 16 });

  it('reads back any well-formed value from its one encoded layer and from itself without escapes', () => {
    fc.assert(
      fc.property(wellFormedText, (value) => {
        expect(decodeCanonicalWorkshopRouteSegment(encodeURIComponent(value))).toBe(value);
        if (!value.includes('%')) expect(decodeCanonicalWorkshopRouteSegment(value)).toBe(value);
      }),
      { numRuns: 300, seed: 20261211 },
    );
  });

  it('rejects an encoded layer whose escapes use lowercase hexadecimal', () => {
    fc.assert(
      fc.property(wellFormedText, (value) => {
        const encoded = encodeURIComponent(value);
        const lowered = encoded.replace(/%[0-9A-F]{2}/gu, (escape) => escape.toLowerCase());
        fc.pre(lowered !== encoded);
        expect(decodeCanonicalWorkshopRouteSegment(lowered)).toBeNull();
      }),
      { numRuns: 200, seed: 20261212 },
    );
  });
});
