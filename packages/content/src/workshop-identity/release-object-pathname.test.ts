import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_RELEASE_ARTIFACT_PATHNAME_PATTERN,
  WORKSHOP_RELEASE_DOCUMENT_PATHNAME_PATTERN,
  buildWorkshopDymodReleaseAssetPathnameV1,
  buildWorkshopDymodReleaseAssetPathnameV2,
  parseWorkshopDymodReleaseAssetPathname,
  parseWorkshopDymodReleaseAssetPathnameV1,
  parseWorkshopDymodReleaseAssetPathnameV2,
  workshopDymodReleaseAssetDerivedPathnames,
  workshopDymodReleaseAssetOgPathname,
  workshopDymodReleaseAssetPathnameSchema,
  workshopDymodReleaseAssetPathnameSchemaV1,
  workshopDymodReleaseAssetPathnameSchemaV2,
  workshopReleaseArtifactPathname,
  workshopReleaseDocumentPathname,
  workshopReleaseKeyedAssetPathname,
} from './release-object-pathname';

const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac37f01';
const version = '12.34.56';
const sha256 = 'a'.repeat(64);
const pathname = `packages/${packageRecordId}/releases/${version}/assets/${sha256}.webp`;

describe('Workshop release object pathnames', () => {
  it.each([
    ['release-document.json', workshopReleaseDocumentPathname, WORKSHOP_RELEASE_DOCUMENT_PATHNAME_PATTERN],
    ['artifact.dymod', workshopReleaseArtifactPathname, WORKSHOP_RELEASE_ARTIFACT_PATHNAME_PATTERN],
  ])('writes the %s pathname its pattern reads', (name, format, pattern) => {
    const formatted = format({ packageRecordId, version });
    expect(formatted).toBe(`packages/${packageRecordId}/releases/${version}/${name}`);
    expect(pattern.exec(formatted)?.groups).toEqual({ packageRecordId, version });
    expect(pattern.test(format({ packageRecordId, version: '1.0.0-rc.1' }))).toBe(false);
  });

  it('writes the release-keyed image pathname its schema reads', () => {
    expect(workshopReleaseKeyedAssetPathname({ packageRecordId, version, sha256 })).toBe(pathname);
  });
});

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

const sharedPathname = `packages/${packageRecordId}/assets/${sha256}.webp`;

describe('Workshop Dymod release asset pathname V2', () => {
  it('builds and parses one canonical package-shared image identity', () => {
    expect(buildWorkshopDymodReleaseAssetPathnameV2({ packageRecordId, sha256 })).toBe(sharedPathname);
    expect(workshopDymodReleaseAssetPathnameSchemaV2.parse(sharedPathname)).toBe(sharedPathname);
    expect(parseWorkshopDymodReleaseAssetPathnameV2(sharedPathname)).toEqual({ packageRecordId, sha256 });
  });

  it.each([
    sharedPathname.replace(packageRecordId, packageRecordId.toUpperCase()),
    sharedPathname.replace(packageRecordId, '019b1022-8a8e-6a86-96e8-3d458ac37f01'),
    sharedPathname.replace(sha256, sha256.toUpperCase()),
    sharedPathname.replace(sha256, sha256.slice(1)),
    sharedPathname.replace('.webp', '.png'),
    sharedPathname.replace('/assets/', '/assets/extra/'),
    `${sharedPathname}/extra`,
    `/${sharedPathname}`,
    `${sharedPathname}?download=1`,
    pathname,
  ])('rejects non-canonical pathname drift and the release-keyed layout: %s', (candidate) => {
    expect(workshopDymodReleaseAssetPathnameSchemaV2.safeParse(candidate).success).toBe(false);
    expect(() => parseWorkshopDymodReleaseAssetPathnameV2(candidate)).toThrow();
  });

  it.each([
    { packageRecordId: packageRecordId.toUpperCase(), sha256 },
    { packageRecordId: '019b1022-8a8e-6a86-96e8-3d458ac37f01', sha256 },
    { packageRecordId, sha256: sha256.toUpperCase() },
    { packageRecordId, sha256: sha256.slice(1) },
    { packageRecordId, version, sha256 },
  ])('rejects non-canonical builder identity %#', (identity) => {
    expect(() => buildWorkshopDymodReleaseAssetPathnameV2(
      identity as Parameters<typeof buildWorkshopDymodReleaseAssetPathnameV2>[0],
    )).toThrow();
  });
});

describe('Workshop Dymod published image pathname of either layout', () => {
  it('reads the release version from V1 and none from V2', () => {
    expect(workshopDymodReleaseAssetPathnameSchema.parse(pathname)).toBe(pathname);
    expect(workshopDymodReleaseAssetPathnameSchema.parse(sharedPathname)).toBe(sharedPathname);
    expect(parseWorkshopDymodReleaseAssetPathname(pathname)).toEqual({ packageRecordId, version, sha256 });
    expect(parseWorkshopDymodReleaseAssetPathname(sharedPathname)).toEqual({ packageRecordId, version: null, sha256 });
  });

  it.each([
    `packages/${packageRecordId}/drafts/${sha256}.webp`,
    `packages/${packageRecordId}/releases/${version}/${sha256}.webp`,
    `packages/${packageRecordId}/assets/${sha256}.og-512w-q88.jpg`,
    `${sharedPathname}?v=1`,
  ])('rejects what neither layout names: %s', (candidate) => {
    expect(workshopDymodReleaseAssetPathnameSchema.safeParse(candidate).success).toBe(false);
    expect(() => parseWorkshopDymodReleaseAssetPathname(candidate)).toThrow();
  });

  it('places the OG derivative beside the image in its own layout', () => {
    expect(workshopDymodReleaseAssetOgPathname(pathname))
      .toBe(`packages/${packageRecordId}/releases/${version}/assets/${sha256}.og-512w-q88.jpg`);
    expect(workshopDymodReleaseAssetOgPathname(sharedPathname))
      .toBe(`packages/${packageRecordId}/assets/${sha256}.og-512w-q88.jpg`);
    expect(workshopDymodReleaseAssetDerivedPathnames(sharedPathname))
      .toEqual([`packages/${packageRecordId}/assets/${sha256}.og-512w-q88.jpg`]);
    expect(() => workshopDymodReleaseAssetOgPathname(`packages/${packageRecordId}/drafts/${sha256}.webp`)).toThrow();
  });
});

describe('Workshop release document and artifact pathnames', () => {
  const releaseDirectory = `packages/${packageRecordId}/releases/${version}`;

  it.each([
    ['ReleaseDocument', WORKSHOP_RELEASE_DOCUMENT_PATHNAME_PATTERN, `${releaseDirectory}/release-document.json`],
    ['artifact', WORKSHOP_RELEASE_ARTIFACT_PATHNAME_PATTERN, `${releaseDirectory}/artifact.dymod`],
  ] as const)('names the %s of one release', (_name, pattern, candidate) => {
    expect(pattern.exec(candidate)?.groups).toEqual({ packageRecordId, version });
  });

  it.each([
    ['ReleaseDocument', WORKSHOP_RELEASE_DOCUMENT_PATHNAME_PATTERN, 'release-document.json'],
    ['artifact', WORKSHOP_RELEASE_ARTIFACT_PATHNAME_PATTERN, 'artifact.dymod'],
  ] as const)('rejects %s pathname drift', (_name, pattern, file) => {
    const candidate = `${releaseDirectory}/${file}`;
    for (const drift of [
      candidate.replace(packageRecordId, packageRecordId.toUpperCase()),
      candidate.replace(packageRecordId, '019b1022-8a8e-6a86-96e8-3d458ac37f01'),
      candidate.replace(version, '12.34.56-beta.1'),
      candidate.replace(version, '012.34.56'),
      `/${candidate}`,
      `${candidate}?download=1`,
      `${releaseDirectory}/assets/${sha256}.webp`,
      pattern === WORKSHOP_RELEASE_DOCUMENT_PATHNAME_PATTERN
        ? `${releaseDirectory}/artifact.dymod`
        : `${releaseDirectory}/release-document.json`,
    ]) {
      expect(pattern.test(drift), drift).toBe(false);
    }
  });
});
