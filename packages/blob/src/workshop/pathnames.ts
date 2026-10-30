import 'server-only';

import { buildWorkshopDymodReleaseAssetPathnameV1 } from '@daoyuan/domain/dymod/release-asset-pathname';
import { valid as validSemver } from 'semver';
import { z } from 'zod';

declare const serverOwnedBlobPathnameBrand: unique symbol;

/** A pathname produced by Workshop's server-side storage policy. */
export type ServerOwnedBlobPathname = string & {
  readonly [serverOwnedBlobPathnameBrand]: true;
};

const storageIdentitySchema = z.uuidv7();
const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/u);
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

const releasePathInputSchema = z.strictObject({
  packageRecordId: storageIdentitySchema,
  version: releaseVersionSchema,
});

const releaseImagePathInputSchema = releasePathInputSchema.extend({
  sha256: sha256Schema,
});

const scriptReviewReportPathInputSchema = z.strictObject({
  packageRecordId: storageIdentitySchema,
  submissionId: storageIdentitySchema,
  attemptId: storageIdentitySchema,
});

type PrivateImagePathInput = z.input<typeof privateImagePathInputSchema>;
type ReleasePathInput = z.input<typeof releasePathInputSchema>;
type ReleaseImagePathInput = z.input<typeof releaseImagePathInputSchema>;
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

/** Published image path required by the signed release manifest contract. */
export function buildReleaseImageBlobPathname(
  input: ReleaseImagePathInput,
): ServerOwnedBlobPathname {
  const { packageRecordId, version, sha256 } = releaseImagePathInputSchema.parse(input);
  return asServerOwnedPathname(
    buildWorkshopDymodReleaseAssetPathnameV1({ packageRecordId, version, sha256 }),
  );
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

/** Private prefix of every pinned Script Review reference snapshot; snapshots never expire. */
export const SCRIPT_REVIEW_REFERENCES_PREFIX = 'script-review/references/';

/**
 * Private prefix of Script Review's optional diagnostic and evaluation
 * artifacts. A 90-day lifecycle rule expires every object under it, so formal
 * reports and reference snapshots never sit under it.
 */
export const SCRIPT_REVIEW_ARTIFACTS_PREFIX = 'script-review/artifacts/';

/**
 * Private prefix of one pinned Script Review reference snapshot: Agent skill
 * directories, each `<skill>/SKILL.md` with its resources. Snapshots of other
 * revisions sit beside it, so a pin change never rewrites a snapshot in use.
 */
export function buildScriptReviewReferencePrefix(revision: string): ServerOwnedBlobPathname {
  return asServerOwnedPathname(
    `${SCRIPT_REVIEW_REFERENCES_PREFIX}${z.string().regex(/^[0-9a-f]{40}$/u).parse(revision)}/`,
  );
}

/** Private prefix of one skill directory of a pinned reference snapshot. */
export function buildScriptReviewReferenceSkillPrefix(revision: string, skill: string): ServerOwnedBlobPathname {
  return asServerOwnedPathname(
    `${buildScriptReviewReferencePrefix(revision)}${z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/u).parse(skill)}/`,
  );
}

/** Published artifact path required by the immutable release contract. */
export function buildReleaseArtifactBlobPathname(input: ReleasePathInput): ServerOwnedBlobPathname {
  const { packageRecordId, version } = releasePathInputSchema.parse(input);
  return asServerOwnedPathname(
    `packages/${packageRecordId}/releases/${version}/artifact.dymod`,
  );
}
