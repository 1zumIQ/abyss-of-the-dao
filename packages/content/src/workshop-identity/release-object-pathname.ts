import { valid as validSemver } from 'semver';
import * as z from 'zod';

import { MANAGED_IMAGE_OG_PROFILE_KEY } from '@daoyuan/content/images';

import {
  RELEASE_DIRECTORY,
  RELEASE_VERSION,
  SHA256,
  WORKSHOP_PACKAGE_IMAGE_PATHNAME_PATTERN,
  WORKSHOP_RELEASE_IMAGE_PATHNAME_PATTERN,
  whole,
} from './release-pathname-grammar';

/**
 * The pathnames of a published release's objects, relative to the public
 * store: its ReleaseDocument, its signed artifact and its images, over the
 * grammar in `release-pathname-grammar.ts`.
 */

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

type ReleaseIdentity = Readonly<{ packageRecordId: string; version: string }>;

/**
 * The pathnames the patterns recognize, from a release its caller has already
 * validated. A Registry Index formats thousands of them, so they check nothing.
 */
export function workshopReleaseDocumentPathname({ packageRecordId, version }: ReleaseIdentity): string {
  return `packages/${packageRecordId}/releases/${version}/release-document.json`;
}

export function workshopReleaseArtifactPathname({ packageRecordId, version }: ReleaseIdentity): string {
  return `packages/${packageRecordId}/releases/${version}/artifact.dymod`;
}

/** An image in the immutable V1 layout, keyed by its release. */
export function workshopReleaseKeyedAssetPathname(
  { packageRecordId, version, sha256 }: ReleaseIdentity & Readonly<{ sha256: string }>,
): string {
  return `packages/${packageRecordId}/releases/${version}/assets/${sha256}.webp`;
}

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

export const workshopDymodReleaseAssetIdentitySchemaV1 = z.strictObject({
  packageRecordId: lowercaseUuidV7Schema,
  version: workshopReleaseVersionSchema,
  sha256: lowercaseSha256Schema,
});

export type WorkshopDymodReleaseAssetIdentityV1 = z.infer<
  typeof workshopDymodReleaseAssetIdentitySchemaV1
>;

/** The named groups are the identity fields. Keep the original pathname for signed documents. */
function releaseAssetPathname<Identity extends object>(
  pattern: RegExp,
  schema: z.ZodType<Identity>,
  version: 'V1' | 'V2',
) {
  const layout = version === 'V1' ? 'immutable V1' : 'package-shared V2';
  const path = z.string().max(512).regex(
    pattern,
    `Workshop Dymod release asset pathname must use the ${layout} content pathname`,
  );
  const error = `Workshop Dymod release asset pathname must contain a canonical ${version} identity`;
  function read(pathname: string) {
    const groups = pattern.exec(pathname)?.groups;
    const identity = groups && schema.safeParse(groups);
    return identity?.success ? Object.freeze(identity.data) : null;
  }
  return {
    pathname: path.refine((pathname) => read(pathname) !== null, error),
    identity: path.transform((pathname, context) => {
      const identity = read(pathname);
      if (identity !== null) return identity;
      context.addIssue({ code: 'custom', message: error });
      return z.NEVER;
    }),
  };
}

const releaseKeyed = releaseAssetPathname(
  WORKSHOP_RELEASE_IMAGE_PATHNAME_PATTERN, workshopDymodReleaseAssetIdentitySchemaV1, 'V1',
);
export const workshopDymodReleaseAssetPathnameSchemaV1 = releaseKeyed.pathname;
export const parseWorkshopDymodReleaseAssetPathnameV1 = releaseKeyed.identity.parse;

export function buildWorkshopDymodReleaseAssetPathnameV1(
  input: WorkshopDymodReleaseAssetIdentityV1,
): string {
  return workshopReleaseKeyedAssetPathname(workshopDymodReleaseAssetIdentitySchemaV1.parse(input));
}

/**
 * V2 keys a published image by its package and content alone, so every release
 * of the package that holds the same bytes names the same object.
 */
export const workshopDymodReleaseAssetIdentitySchemaV2 =
  workshopDymodReleaseAssetIdentitySchemaV1.omit({ version: true });

export type WorkshopDymodReleaseAssetIdentityV2 = z.infer<
  typeof workshopDymodReleaseAssetIdentitySchemaV2
>;

const packageShared = releaseAssetPathname(
  WORKSHOP_PACKAGE_IMAGE_PATHNAME_PATTERN, workshopDymodReleaseAssetIdentitySchemaV2, 'V2',
);
export const workshopDymodReleaseAssetPathnameSchemaV2 = packageShared.pathname;
export const parseWorkshopDymodReleaseAssetPathnameV2 = packageShared.identity.parse;

export function buildWorkshopDymodReleaseAssetPathnameV2(
  input: WorkshopDymodReleaseAssetIdentityV2,
): string {
  const { packageRecordId, sha256 } =
    workshopDymodReleaseAssetIdentitySchemaV2.parse(input);
  return `packages/${packageRecordId}/assets/${sha256}.webp`;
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

const releaseAssetIdentity = z.union([
  releaseKeyed.identity,
  packageShared.identity.transform((identity) => Object.freeze({ ...identity, version: null })),
]);

/** What a published image pathname of either layout names. V2 has no release version. */
export type WorkshopDymodReleaseAssetIdentity = z.output<typeof releaseAssetIdentity>;
export const parseWorkshopDymodReleaseAssetPathname = releaseAssetIdentity.parse;

/** Non-throwing for cross-field refinements, which can also receive an invalid pathname. */
export function readWorkshopDymodReleaseAssetIdentity(pathname: string): WorkshopDymodReleaseAssetIdentity | null {
  const result = releaseAssetIdentity.safeParse(pathname);
  return result.success ? result.data : null;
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
