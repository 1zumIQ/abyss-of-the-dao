import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  buildWorkshopDymodReleaseAssetPathnameV1,
  buildWorkshopDymodReleaseAssetPathnameV2,
  parseWorkshopDymodReleaseAssetPathname,
  parseWorkshopDymodReleaseAssetPathnameV1,
  parseWorkshopDymodReleaseAssetPathnameV2,
  workshopDymodReleaseAssetOgPathname,
  workshopDymodReleaseAssetPathnameSchema,
} from './release-object-pathname';

const hex = (length: number) => fc.string({
  unit: fc.constantFrom(...'0123456789abcdef'),
  minLength: length,
  maxLength: length,
});
const packageRecordIdArb = fc.uuid({ version: 7 });
const versionArb = fc.tuple(fc.nat(100_000), fc.nat(100_000), fc.nat(100_000))
  .map((parts) => parts.join('.'));
const sha256Arb = hex(64);
const v1Arb = fc.record({ packageRecordId: packageRecordIdArb, version: versionArb, sha256: sha256Arb });
const v2Arb = fc.record({ packageRecordId: packageRecordIdArb, sha256: sha256Arb });
const assetArb = fc.oneof(
  v1Arb.map((identity) => buildWorkshopDymodReleaseAssetPathnameV1(identity)),
  v2Arb.map((identity) => buildWorkshopDymodReleaseAssetPathnameV2(identity)),
);

describe('published image pathnames', () => {
  it('parses a built V1 pathname back to its identity, in its own layout and in either', () => {
    fc.assert(
      fc.property(v1Arb, (identity) => {
        const pathname = buildWorkshopDymodReleaseAssetPathnameV1(identity);
        expect(parseWorkshopDymodReleaseAssetPathnameV1(pathname)).toEqual(identity);
        expect(parseWorkshopDymodReleaseAssetPathname(pathname)).toEqual(identity);
        expect(() => parseWorkshopDymodReleaseAssetPathnameV2(pathname)).toThrow();
      }),
      { numRuns: 200, seed: 20261208 },
    );
  });

  it('parses a built V2 pathname back to its identity with no release version', () => {
    fc.assert(
      fc.property(v2Arb, (identity) => {
        const pathname = buildWorkshopDymodReleaseAssetPathnameV2(identity);
        expect(parseWorkshopDymodReleaseAssetPathnameV2(pathname)).toEqual(identity);
        expect(parseWorkshopDymodReleaseAssetPathname(pathname)).toEqual({ ...identity, version: null });
        expect(() => parseWorkshopDymodReleaseAssetPathnameV1(pathname)).toThrow();
      }),
      { numRuns: 200, seed: 20261209 },
    );
  });

  it('names distinct images by distinct OG derivatives that are never image pathnames', () => {
    fc.assert(
      fc.property(assetArb, assetArb, (left, right) => {
        const leftOg = workshopDymodReleaseAssetOgPathname(left);
        const rightOg = workshopDymodReleaseAssetOgPathname(right);
        expect(leftOg === rightOg).toBe(left === right);
        expect(workshopDymodReleaseAssetPathnameSchema.safeParse(leftOg).success).toBe(false);
        expect(leftOg.slice(0, leftOg.lastIndexOf('/'))).toBe(left.slice(0, left.lastIndexOf('/')));
      }),
      { numRuns: 200, seed: 20261210 },
    );
  });

  it('rejects a built pathname once any lowercase hexadecimal letter in it is uppercased', () => {
    fc.assert(
      fc.property(assetArb, fc.nat(), (pathname, choice) => {
        const positions = [...pathname.matchAll(/[a-f]/gu)]
          .map(({ index }) => index)
          .filter((index) => index >= 'packages/'.length);
        fc.pre(positions.length > 0);
        const position = positions[choice % positions.length]!;
        const mutated = `${pathname.slice(0, position)}${pathname[position]!.toUpperCase()}${pathname.slice(position + 1)}`;
        expect(workshopDymodReleaseAssetPathnameSchema.safeParse(mutated).success).toBe(false);
      }),
      { numRuns: 200, seed: 20261211 },
    );
  });
});
