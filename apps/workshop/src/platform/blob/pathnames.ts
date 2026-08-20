import 'server-only';

import { buildWorkshopDymodReleaseAssetPathnameV1 } from '@daoyuan/catalog/embed/protocol/workshop-dymod/release-asset-pathname';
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

const quarantinePathInputSchema = z.strictObject({
  uploadIntentId: storageIdentitySchema,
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

export type QuarantinePathInput = z.input<typeof quarantinePathInputSchema>;
export type PrivateImagePathInput = z.input<typeof privateImagePathInputSchema>;
export type ReleasePathInput = z.input<typeof releasePathInputSchema>;
export type ReleaseImagePathInput = z.input<typeof releaseImagePathInputSchema>;

function asServerOwnedPathname(pathname: string): ServerOwnedBlobPathname {
  return pathname as ServerOwnedBlobPathname;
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

/** Raw uploads are isolated from all referenceable private objects. */
export function buildQuarantineBlobPathname(input: QuarantinePathInput): ServerOwnedBlobPathname {
  const { uploadIntentId } = quarantinePathInputSchema.parse(input);
  return asServerOwnedPathname(`quarantine/${uploadIntentId}/source`);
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

/** Published artifact path required by the immutable release contract. */
export function buildReleaseArtifactBlobPathname(input: ReleasePathInput): ServerOwnedBlobPathname {
  const { packageRecordId, version } = releasePathInputSchema.parse(input);
  return asServerOwnedPathname(
    `packages/${packageRecordId}/releases/${version}/artifact.dymod`,
  );
}
