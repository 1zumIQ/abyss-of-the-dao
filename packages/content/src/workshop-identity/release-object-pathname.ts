import { valid as validSemver } from 'semver';
import { z } from 'zod';

import { MANAGED_IMAGE_OG_PROFILE_KEY } from '@daoyuan/content/images';

import { WORKSHOP_UUID_V7_SOURCE } from './index';

/**
 * The pathnames of a published release's objects, relative to the public
 * store: its ReleaseDocument, its signed artifact and its images. Every
 * pattern and schema that recognizes these pathnames takes its grammar from
 * here. A package record is a lowercase UUIDv7, a release version a stable
 * SemVer core without leading zeros, and an image is named by its lowercase
 * SHA-256.
 */
const RELEASE_VERSION = '(?:0|[1-9][0-9]*)\\.(?:0|[1-9][0-9]*)\\.(?:0|[1-9][0-9]*)';
const SHA256 = '[0-9a-f]{64}';
const PACKAGE_DIRECTORY = `packages/(?<packageRecordId>${WORKSHOP_UUID_V7_SOURCE})`;
const RELEASE_DIRECTORY = `${PACKAGE_DIRECTORY}/releases/(?<version>${RELEASE_VERSION})`;

function whole(source: string): RegExp {
  return new RegExp(`^${source}$`, 'u');
}

/**
 * `packages/<packageRecordId>/releases/<version>/release-document.json`, with
 * the `packageRecordId` and `version` groups.
 */
export const WORKSHOP_RELEASE_DOCUMENT_PATHNAME_PATTERN = whole(`${RELEASE_DIRECTORY}/release-document\\.json`);

/**
 * `packages/<packageRecordId>/releases/<version>/artifact.dymod`, with the
 * `packageRecordId` and `version` groups.
 */
export const WORKSHOP_RELEASE_ARTIFACT_PATHNAME_PATTERN = whole(`${RELEASE_DIRECTORY}/artifact\\.dymod`);

const lowercaseUuidV7Schema = z.uuidv7().refine(
  (value) => value === value.toLowerCase(),
  'Package record ID must be a lowercase UUIDv7',
);

/** The `<version>` of a release's pathnames. */
export const workshopReleaseVersionSchema = z.string().regex(whole(RELEASE_VERSION)).refine(
  (value) => validSemver(value) === value,
  'Release version must be a canonical stable SemVer',
);

const lowercaseSha256Schema = z.string().regex(whole(SHA256));

const workshopDymodReleaseAssetPathnamePattern = whole(`${RELEASE_DIRECTORY}/assets/(?<sha256>${SHA256})\\.webp`);

export const workshopDymodReleaseAssetIdentitySchemaV1 = z.strictObject({
  packageRecordId: lowercaseUuidV7Schema,
  version: workshopReleaseVersionSchema,
  sha256: lowercaseSha256Schema,
});

export type WorkshopDymodReleaseAssetIdentityV1 = z.infer<
  typeof workshopDymodReleaseAssetIdentitySchemaV1
>;

function decodeWorkshopDymodReleaseAssetPathnameV1(
  pathname: string,
): WorkshopDymodReleaseAssetIdentityV1 | null {
  const groups = workshopDymodReleaseAssetPathnamePattern.exec(pathname)?.groups;
  if (!groups) return null;
  const identity = workshopDymodReleaseAssetIdentitySchemaV1.safeParse({
    packageRecordId: groups.packageRecordId,
    version: groups.version,
    sha256: groups.sha256,
  });
  return identity.success ? Object.freeze(identity.data) : null;
}

export const workshopDymodReleaseAssetPathnameSchemaV1 = z.string()
  .max(512)
  .regex(
    workshopDymodReleaseAssetPathnamePattern,
    'Workshop Dymod release asset pathname must use the immutable V1 content pathname',
  )
  .refine(
    (pathname) => decodeWorkshopDymodReleaseAssetPathnameV1(pathname) !== null,
    'Workshop Dymod release asset pathname must contain a canonical V1 identity',
  );

export function buildWorkshopDymodReleaseAssetPathnameV1(
  input: WorkshopDymodReleaseAssetIdentityV1,
): string {
  const { packageRecordId, version, sha256 } =
    workshopDymodReleaseAssetIdentitySchemaV1.parse(input);
  return `packages/${packageRecordId}/releases/${version}/assets/${sha256}.webp`;
}

export function parseWorkshopDymodReleaseAssetPathnameV1(
  input: unknown,
): WorkshopDymodReleaseAssetIdentityV1 {
  const pathname = workshopDymodReleaseAssetPathnameSchemaV1.parse(input);
  const identity = decodeWorkshopDymodReleaseAssetPathnameV1(pathname);
  if (identity === null) {
    throw new TypeError('Workshop Dymod release asset pathname is invalid');
  }
  return identity;
}

const workshopDymodReleaseAssetPathnamePatternV2 = whole(`${PACKAGE_DIRECTORY}/assets/(?<sha256>${SHA256})\\.webp`);

/**
 * V2 keys a published image by its package and content alone, so every release
 * of the package that holds the same bytes names the same object.
 */
export const workshopDymodReleaseAssetIdentitySchemaV2 = z.strictObject({
  packageRecordId: lowercaseUuidV7Schema,
  sha256: lowercaseSha256Schema,
});

export type WorkshopDymodReleaseAssetIdentityV2 = z.infer<
  typeof workshopDymodReleaseAssetIdentitySchemaV2
>;

function decodeWorkshopDymodReleaseAssetPathnameV2(
  pathname: string,
): WorkshopDymodReleaseAssetIdentityV2 | null {
  const groups = workshopDymodReleaseAssetPathnamePatternV2.exec(pathname)?.groups;
  if (!groups) return null;
  const identity = workshopDymodReleaseAssetIdentitySchemaV2.safeParse({
    packageRecordId: groups.packageRecordId,
    sha256: groups.sha256,
  });
  return identity.success ? Object.freeze(identity.data) : null;
}

export const workshopDymodReleaseAssetPathnameSchemaV2 = z.string()
  .max(512)
  .regex(
    workshopDymodReleaseAssetPathnamePatternV2,
    'Workshop Dymod release asset pathname must use the package-shared V2 content pathname',
  )
  .refine(
    (pathname) => decodeWorkshopDymodReleaseAssetPathnameV2(pathname) !== null,
    'Workshop Dymod release asset pathname must contain a canonical V2 identity',
  );

export function buildWorkshopDymodReleaseAssetPathnameV2(
  input: WorkshopDymodReleaseAssetIdentityV2,
): string {
  const { packageRecordId, sha256 } =
    workshopDymodReleaseAssetIdentitySchemaV2.parse(input);
  return `packages/${packageRecordId}/assets/${sha256}.webp`;
}

export function parseWorkshopDymodReleaseAssetPathnameV2(
  input: unknown,
): WorkshopDymodReleaseAssetIdentityV2 {
  const pathname = workshopDymodReleaseAssetPathnameSchemaV2.parse(input);
  const identity = decodeWorkshopDymodReleaseAssetPathnameV2(pathname);
  if (identity === null) {
    throw new TypeError('Workshop Dymod release asset pathname is invalid');
  }
  return identity;
}

/**
 * A published image pathname in either layout. Contracts that carry one name
 * the layout their version admits; this is for readers of every version, which
 * take the pathname as signed and never rebuild it.
 */
export const workshopDymodReleaseAssetPathnameSchema = z.union([
  workshopDymodReleaseAssetPathnameSchemaV1,
  workshopDymodReleaseAssetPathnameSchemaV2,
]);

/** What a published image pathname of either layout names; V2 has no release version. */
export type WorkshopDymodReleaseAssetIdentity = Readonly<{
  packageRecordId: string;
  version: string | null;
  sha256: string;
}>;

export function parseWorkshopDymodReleaseAssetPathname(
  input: unknown,
): WorkshopDymodReleaseAssetIdentity {
  const pathname = workshopDymodReleaseAssetPathnameSchema.parse(input);
  const shared = decodeWorkshopDymodReleaseAssetPathnameV2(pathname);
  if (shared !== null) return Object.freeze({ ...shared, version: null });
  return parseWorkshopDymodReleaseAssetPathnameV1(pathname);
}

/**
 * Where the OG derivative of a published image lives: beside the image, named
 * by the image's content identity and the OG profile. It is not part of the
 * signed release; it is prepared on use and removed with its image.
 */
export function workshopDymodReleaseAssetOgPathname(assetPathname: string): string {
  const pathname = workshopDymodReleaseAssetPathnameSchema.parse(assetPathname);
  return `${pathname.slice(0, -'.webp'.length)}.${MANAGED_IMAGE_OG_PROFILE_KEY}.jpg`;
}

/** Every derived resource a published image can have, for removal with it. A retired profile keeps its name here. */
export function workshopDymodReleaseAssetDerivedPathnames(assetPathname: string): readonly string[] {
  return [workshopDymodReleaseAssetOgPathname(assetPathname)];
}
