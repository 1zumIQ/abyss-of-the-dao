import 'server-only';

import {
  buildWorkshopDymodReleaseAssetPathnameV1,
  buildWorkshopDymodReleaseAssetPathnameV2,
  workshopDymodReleaseAssetDerivedPathnames,
  workshopDymodReleaseAssetOgPathname,
} from '@daoyuan/domain/dymod/release-asset-pathname';
import { sha256Schema } from '@daoyuan/domain/mod-content/primitives';
import { valid as validSemver } from 'semver';
import { z } from 'zod';

declare const serverOwnedBlobPathnameBrand: unique symbol;

/** A pathname produced by Workshop's server-side storage policy. */
export type ServerOwnedBlobPathname = string & {
  readonly [serverOwnedBlobPathnameBrand]: true;
};

const storageIdentitySchema = z.uuidv7();
const releaseVersionSchema = z.string().regex(
  /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)$/u,
).refine((value) => validSemver(value) === value, {
  message: 'Release version must be a canonical stable SemVer',
});

const privateImagePathInputSchema = z.strictObject({
  packageRecordId: storageIdentitySchema,
  draftId: storageIdentitySchema,
  privateObjectId: storageIdentitySchema,
  sha256: sha256Schema,
});

const privateEntryContentPathInputSchema = z.strictObject({
  packageRecordId: storageIdentitySchema,
  sha256: sha256Schema,
});

const packageImagePathInputSchema = z.strictObject({
  packageRecordId: storageIdentitySchema,
  sha256: sha256Schema,
});

const releasePathInputSchema = z.strictObject({
  packageRecordId: storageIdentitySchema,
  version: releaseVersionSchema,
});

const scriptReviewReportPathInputSchema = z.strictObject({
  packageRecordId: storageIdentitySchema,
  submissionId: storageIdentitySchema,
  attemptId: storageIdentitySchema,
});

type PrivateImagePathInput = z.input<typeof privateImagePathInputSchema>;
type ReleasePathInput = z.input<typeof releasePathInputSchema>;
type ReleaseImagePathInput = ReleasePathInput & { sha256: string };
type ScriptReviewReportPathInput = z.input<typeof scriptReviewReportPathInputSchema>;

export function asServerOwnedPathname(pathname: string): ServerOwnedBlobPathname {
  return pathname as ServerOwnedBlobPathname;
}

const PRIVATE_IMAGE_PATH_REGEX =
  /^packages\/([0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/drafts\/([0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/assets\/([0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/([0-9a-f]{64})\.webp$/u;

type ParsedPrivateImagePath = Readonly<{
  packageRecordId: string;
  draftId: string;
  privateObjectId: string;
  sha256: string;
}>;

/**
 * Parses and verifies that a pathname strictly complies with Workshop's server-owned
 * private image layout constraint: `packages/{pkgId}/drafts/{draftId}/assets/{objId}/{sha256}.webp`.
 */
export function parsePrivateImageBlobPathname(
  pathname: string,
): ParsedPrivateImagePath | null {
  const match = PRIVATE_IMAGE_PATH_REGEX.exec(pathname);
  if (!match) return null;
  return Object.freeze({
    packageRecordId: match[1]!,
    draftId: match[2]!,
    privateObjectId: match[3]!,
    sha256: match[4]!,
  });
}

/**
 * Proves that a persisted storage pathname belongs to the expected package, private image
 * object, and SHA-256 content address, while permitting the draft segment to remain tied
 * to whichever valid draft lifecycle the object bytes were originally uploaded under.
 */
export function isAuthenticPrivateImageBlobPathname(
  pathname: string,
  expected: Readonly<{
    packageRecordId: string;
    privateObjectId: string;
    sha256: string;
  }>,
): boolean {
  const parsed = parsePrivateImageBlobPathname(pathname);
  return parsed !== null
    && parsed.packageRecordId === expected.packageRecordId
    && parsed.privateObjectId === expected.privateObjectId
    && parsed.sha256 === expected.sha256;
}

/** Stable mutable pointer for the current signed Registry snapshot. */
export function buildRegistryCurrentBlobPathname(): ServerOwnedBlobPathname {
  return asServerOwnedPathname('workshop-static/registry/v1/current.json');
}

/** Immutable Registry projection for one planned package release. */
export function buildRegistryReleaseDocumentBlobPathname(
  input: ReleasePathInput,
): ServerOwnedBlobPathname {
  const { packageRecordId, version } = releasePathInputSchema.parse(input);
  return asServerOwnedPathname(
    `packages/${packageRecordId}/releases/${version}/release-document.json`,
  );
}

/** Canonical draft bytes are immutable and content-addressed within their draft namespace. */
export function buildPrivateImageBlobPathname(
  input: PrivateImagePathInput,
): ServerOwnedBlobPathname {
  const {
    packageRecordId,
    draftId,
    privateObjectId,
    sha256,
  } = privateImagePathInputSchema.parse(input);
  return asServerOwnedPathname(
    `packages/${packageRecordId}/drafts/${draftId}/assets/${privateObjectId}/${sha256}.webp`,
  );
}

/**
 * Regex/script entry content is content-addressed within its package, so
 * equal canonical bytes share one object across entries, snapshots and
 * versions of that package.
 */
export function buildPrivateEntryContentBlobPathname(
  input: z.input<typeof privateEntryContentPathInputSchema>,
): ServerOwnedBlobPathname {
  const { packageRecordId, sha256 } = privateEntryContentPathInputSchema.parse(input);
  return asServerOwnedPathname(`packages/${packageRecordId}/entry-content/${sha256}.json`);
}

/**
 * Release-keyed published image path (pathname V1) of the releases whose
 * signed manifest names it. New publications use the package image path.
 */
export function buildReleaseImageBlobPathname(
  input: ReleaseImagePathInput,
): ServerOwnedBlobPathname {
  return asServerOwnedPathname(
    buildWorkshopDymodReleaseAssetPathnameV1(input),
  );
}

/**
 * Published image path shared by every release of one package (pathname V2):
 * content-addressed within the package, so equal bytes are stored once per
 * package and environment and changed bytes get a new object.
 */
export function buildPackageImageBlobPathname(
  input: z.input<typeof packageImagePathInputSchema>,
): ServerOwnedBlobPathname {
  return asServerOwnedPathname(
    buildWorkshopDymodReleaseAssetPathnameV2(packageImagePathInputSchema.parse(input)),
  );
}

/** The OG derivative beside a published image. */
export function buildReleaseImageOgBlobPathname(assetPathname: string): ServerOwnedBlobPathname {
  return asServerOwnedPathname(workshopDymodReleaseAssetOgPathname(assetPathname));
}

/** Every derived object of a published image; they are deleted with it. */
export function buildReleaseImageDerivedBlobPathnames(
  assetPathname: string,
): readonly ServerOwnedBlobPathname[] {
  return workshopDymodReleaseAssetDerivedPathnames(assetPathname).map(asServerOwnedPathname);
}

/** Private formal report of one Script Review attempt; each retry writes its own object. */
export function buildScriptReviewReportBlobPathname(
  input: ScriptReviewReportPathInput,
): ServerOwnedBlobPathname {
  const { packageRecordId, submissionId, attemptId } = scriptReviewReportPathInputSchema.parse(input);
  return asServerOwnedPathname(
    `packages/${packageRecordId}/submissions/${submissionId}/script-review/${attemptId}/report.json`,
  );
}

/** Private prefix of every published review SDK commit; publications never expire. */
export const SCRIPT_REVIEW_REFERENCES_PREFIX = 'script-review/references/';

/**
 * Private prefix of Script Review's optional diagnostic and evaluation
 * artifacts. A 90-day lifecycle rule expires every object under it, so formal
 * reports and review SDK publications never sit under it.
 */
export const SCRIPT_REVIEW_ARTIFACTS_PREFIX = 'script-review/artifacts/';

/**
 * Private prefix of one published review SDK commit: its archive, trusted files
 * and manifest. Other commits sit beside it, so publishing never rewrites one in
 * use.
 */
export function buildScriptReviewReferencePrefix(revision: string): ServerOwnedBlobPathname {
  return asServerOwnedPathname(
    `${SCRIPT_REVIEW_REFERENCES_PREFIX}${z.string().regex(/^[0-9a-f]{40}$/u).parse(revision)}/`,
  );
}

/** Private prefix of every published Wiki SDK commit; publications never expire. */
export const WIKI_SDK_PREFIX = 'wiki/sdk/';

/**
 * Private prefix of one published Wiki SDK commit: its archive, trusted files
 * and manifest. Other commits sit beside it, so publishing never rewrites one
 * in use.
 */
export function buildWikiSdkPrefix(revision: string): ServerOwnedBlobPathname {
  return asServerOwnedPathname(`${WIKI_SDK_PREFIX}${z.string().regex(/^[0-9a-f]{40}$/u).parse(revision)}/`);
}

/** Published artifact path required by the immutable release contract. */
export function buildReleaseArtifactBlobPathname(input: ReleasePathInput): ServerOwnedBlobPathname {
  const { packageRecordId, version } = releasePathInputSchema.parse(input);
  return asServerOwnedPathname(
    `packages/${packageRecordId}/releases/${version}/artifact.dymod`,
  );
}
