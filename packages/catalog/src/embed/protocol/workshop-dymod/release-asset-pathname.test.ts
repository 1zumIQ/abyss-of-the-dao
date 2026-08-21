import { describe, expect, it } from 'vitest';

import {
  buildWorkshopDymodReleaseAssetPathnameV1,
  parseWorkshopDymodReleaseAssetPathnameV1,
  workshopDymodReleaseAssetPathnameSchemaV1,
} from './release-asset-pathname';

const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac37f01';
const version = '12.34.56';
const sha256 = 'a'.repeat(64);
const pathname = `packages/${packageRecordId}/releases/${version}/assets/${sha256}.webp`;

describe('Workshop Dymod release asset pathname V1', () => {
  it('builds and parses one canonical public release asset identity', () => {
    expect(buildWorkshopDymodReleaseAssetPathnameV1({
      packageRecordId,
      version,
      sha256,
    })).toBe(pathname);
    expect(workshopDymodReleaseAssetPathnameSchemaV1.parse(pathname)).toBe(pathname);
    expect(parseWorkshopDymodReleaseAssetPathnameV1(pathname)).toEqual({
      packageRecordId,
      version,
      sha256,
    });
  });

  it.each([
    pathname.replace(packageRecordId, packageRecordId.toUpperCase()),
    pathname.replace(packageRecordId, '019b1022-8a8e-6a86-96e8-3d458ac37f01'),
    pathname.replace(version, '12.34.56-beta.1'),
    pathname.replace(version, '012.34.56'),
    pathname.replace(version, '999999999999999999999.0.0'),
    pathname.replace(sha256, sha256.toUpperCase()),
    pathname.replace('.webp', '.png'),
    `${pathname}?download=1`,
    `${pathname}/extra`,
  ])('rejects non-canonical pathname drift: %s', (candidate) => {
    expect(workshopDymodReleaseAssetPathnameSchemaV1.safeParse(candidate).success).toBe(false);
    expect(() => parseWorkshopDymodReleaseAssetPathnameV1(candidate)).toThrow();
  });

  it.each([
    { packageRecordId: packageRecordId.toUpperCase(), version, sha256 },
    { packageRecordId, version: '12.34.56+build.1', sha256 },
    { packageRecordId, version, sha256: sha256.toUpperCase() },
  ])('rejects non-canonical builder identity %#', (identity) => {
    expect(() => buildWorkshopDymodReleaseAssetPathnameV1(identity)).toThrow();
  });
});
