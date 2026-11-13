import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import {
  buildWorkshopDymodReleaseAssetPathnameV1,
  buildWorkshopDymodReleaseAssetPathnameV2,
  workshopDymodReleaseAssetPathnameSchema,
} from '@daoyuan/domain/dymod/release-asset-pathname';
import { z } from 'zod';

import { WORKSHOP_PUBLIC_BLOB_URL_MAX_BYTES, WORKSHOP_RELEASE_MAX_IMAGE_COUNT } from '@daoyuan/domain/assets';
import { workflowRunIdSchema } from '@daoyuan/schema/text';
import {
  dlcPackageSchemaV1,
  modPackageSchemaV1,
  normalizedTextSchema,
  packageVersionSchema,
} from '@daoyuan/domain/mod-content';
import {
  packageReleaseEnvironmentSchema,
} from '@daoyuan/domain/mod-content/release-identity';


export {
  packageReleaseIdSchema,
} from '@daoyuan/domain/mod-content/release-identity';

const PublicationFailureSchemaVersion = 1 as const;

export const publicationBuildIdSchema = z.uuidv7();
export const publicationAttemptIdSchema = z.uuidv7();
export const publicationObjectIdSchema = z.uuidv7();
export const blobCleanupBatchIdSchema = z.uuidv7();
export const blobCleanupItemIdSchema = z.uuidv7();

export const publicationPackageIdSchema = z.union([
  dlcPackageSchemaV1.shape.id,
  modPackageSchemaV1.shape.id,
]);

export const publicationEnvironmentSchema = packageReleaseEnvironmentSchema;
export const publicationPublicStoreIdentitySchema = z.enum([
  'workshop-blob-public',
  'workshop-preview-blob-public',
]);

export const publicationPrivateStoreIdentitySchema = z.enum([
  'workshop-blob-private',
  'workshop-preview-blob-private',
]);

export const publicationStoreIdentitySchema = z.union([
  publicationPublicStoreIdentitySchema,
  publicationPrivateStoreIdentitySchema,
]);

const PUBLICATION_PUBLIC_STORE_BY_ENVIRONMENT = Object.freeze({
  production: 'workshop-blob-public',
  preview: 'workshop-preview-blob-public',
} as const);

const PUBLICATION_PRIVATE_STORE_BY_ENVIRONMENT = Object.freeze({
  production: 'workshop-blob-private',
  preview: 'workshop-preview-blob-private',
} as const);

export const publicationStoreSchema = z.enum(['public', 'private']);

export const publicationWorkflowRunIdSchema = workflowRunIdSchema;

export const publicationEtagSchema = z.string()
  .min(1)
  .max(1_024)
  .regex(/^[\u0021-\u007e]+$/u, 'Blob ETag must contain only visible ASCII');

export const publicationFailureClassificationSchema = z.enum([
  'workflow_start',
  'configuration',
  'source_integrity',
  'content_build',
  'artifact_build',
  'signing',
  'object_write',
  'object_verification',
  'finalization',
  'publication_terminated',
  'cleanup',
  'infrastructure',
]);

/** Failure kinds an exact registered Workflow run may persist before claim. */
export const publicationPreClaimExecutionFailureClassificationSchema = z.enum([
  'configuration',
  'source_integrity',
  'infrastructure',
  'publication_terminated',
]);

export const publicationFailureCodeSchema = z.string()
  .min(1)
  .max(64)
  .regex(/^[A-Z][A-Z0-9_]*$/u, 'Publication failure codes must be stable identifiers');

/** Raw provider errors, credentials, and internal pathnames never enter this safe record. */
export const publicationFailureDataSchemaV1 = z.object({
  code: publicationFailureCodeSchema,
  classification: publicationFailureClassificationSchema,
  retryable: z.boolean(),
  safeMessage: normalizedTextSchema.min(1).max(512),
});

/** Strict unwrapped projection keeps provider details out of Workflow records. */
export const publicationFailureSchemaV1 = publicationFailureDataSchemaV1.strict();

export const publicationFailureCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: PublicationFailureSchemaVersion,
  dataSchema: publicationFailureDataSchemaV1,
});
export const publicationFailureEnvelopeSchemaV1 = publicationFailureCodec.currentSchema;

export const PUBLICATION_MAX_ASSET_OBJECTS = WORKSHOP_RELEASE_MAX_IMAGE_COUNT;
export const PUBLICATION_MAX_OBJECTS = PUBLICATION_MAX_ASSET_OBJECTS + 1;
const PUBLICATION_OBJECT_PATHNAME_MAX_BYTES = 512;
const PUBLICATION_OBJECT_URL_MAX_BYTES = WORKSHOP_PUBLIC_BLOB_URL_MAX_BYTES;

const utf8Encoder = new TextEncoder();
const uuidV7Pattern = '[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const releaseVersionPattern = '(?:0|[1-9][0-9]*)\\.(?:0|[1-9][0-9]*)\\.(?:0|[1-9][0-9]*)';
const releaseArtifactPathnamePattern = new RegExp(
  `^packages/${uuidV7Pattern}/releases/${releaseVersionPattern}/artifact\\.dymod$`,
  'u',
);

export const publicationObjectPathnameSchema = z.string()
  .refine(
    (value) => releaseArtifactPathnamePattern.test(value)
      || workshopDymodReleaseAssetPathnameSchema.safeParse(value).success,
    'Publication object pathname must identify an immutable release object',
  )
  .refine(
    (value) => utf8Encoder.encode(value).byteLength <= PUBLICATION_OBJECT_PATHNAME_MAX_BYTES,
    `Publication object pathname must not exceed ${PUBLICATION_OBJECT_PATHNAME_MAX_BYTES} UTF-8 bytes`,
  );

function isCanonicalHttpsOrigin(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:'
      && parsed.username === ''
      && parsed.password === ''
      && parsed.origin === value;
  } catch {
    return false;
  }
}

function isCanonicalObjectUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:'
      && parsed.username === ''
      && parsed.password === ''
      && parsed.search === ''
      && parsed.hash === ''
      && parsed.toString() === value;
  } catch {
    return false;
  }
}

function isCanonicalDownloadUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:'
      && parsed.username === ''
      && parsed.password === ''
      && parsed.hash === ''
      && parsed.search !== ''
      && parsed.toString() === value;
  } catch {
    return false;
  }
}

export const publicationPublicOriginSchema = z.url()
  .max(PUBLICATION_OBJECT_URL_MAX_BYTES)
  .refine(isCanonicalHttpsOrigin, 'Public Blob origin must be a canonical HTTPS origin');

export const publicationObjectUrlSchema = z.url()
  .max(PUBLICATION_OBJECT_URL_MAX_BYTES)
  .refine(
    isCanonicalObjectUrl,
    'Publication object URL must be canonical HTTPS without credentials, query, or fragment',
  );

export const publicationObjectDownloadUrlSchema = z.url()
  .max(PUBLICATION_OBJECT_URL_MAX_BYTES)
  .refine(
    isCanonicalDownloadUrl,
    'Publication download URL must be canonical HTTPS with provider download parameters',
  );

/** Provider query semantics stay in storage adapters; domain binds only object identity. */
export function publicationDownloadUrlMatchesObjectUrl(
  url: string,
  downloadUrl: string,
): boolean {
  const parsedUrl = new URL(publicationObjectUrlSchema.parse(url));
  const parsedDownloadUrl = new URL(publicationObjectDownloadUrlSchema.parse(downloadUrl));
  return parsedDownloadUrl.origin === parsedUrl.origin
    && parsedDownloadUrl.pathname === parsedUrl.pathname;
}

function releaseObjectPrefix(
  packageRecordId: string,
  version: string,
): string {
  const parsedPackageRecordId = z.uuidv7().parse(packageRecordId);
  const parsedVersion = packageVersionSchema.parse(version);
  return `packages/${parsedPackageRecordId}/releases/${parsedVersion}`;
}

export function releaseArtifactPathname(
  packageRecordId: string,
  version: string,
): string {
  return publicationObjectPathnameSchema.parse(
    `${releaseObjectPrefix(packageRecordId, version)}/artifact.dymod`,
  );
}

/**
 * Where a release's image is published. Pathname version 1 keys it by the
 * release; version 2 keys it by the package alone, so every release of the
 * package holding the same bytes names one object. A publication's frozen
 * content compiler profile selects the version.
 */
export type PublicationImagePathnameVersion = 1 | 2;

export function releaseAssetPathname(
  pathnameVersion: PublicationImagePathnameVersion,
  packageRecordId: string,
  version: string,
  sha256: string,
): string {
  return publicationObjectPathnameSchema.parse(pathnameVersion === 2
    ? buildWorkshopDymodReleaseAssetPathnameV2({
        packageRecordId: z.uuidv7().parse(packageRecordId),
        sha256,
      })
    : buildWorkshopDymodReleaseAssetPathnameV1({
        packageRecordId,
        version,
        sha256,
      }));
}

/**
 * Whether a pathname is this release image's object in either layout. Records
 * that outlive their plan (ledger rows, cleanup items) carry no profile, so
 * they prove only that the pathname derives from their own content identity.
 */
export function isReleaseAssetPathname(
  pathname: string,
  packageRecordId: string,
  version: string,
  sha256: string,
): boolean {
  return pathname === releaseAssetPathname(1, packageRecordId, version, sha256)
    || pathname === releaseAssetPathname(2, packageRecordId, version, sha256);
}

export function publicationObjectUrl(origin: string, pathname: string): string {
  const parsedOrigin = publicationPublicOriginSchema.parse(origin);
  const parsedPathname = publicationObjectPathnameSchema.parse(pathname);
  return publicationObjectUrlSchema.parse(`${parsedOrigin}/${parsedPathname}`);
}

export function publicStoreIdentityForEnvironment(
  environment: z.infer<typeof publicationEnvironmentSchema>,
): z.infer<typeof publicationPublicStoreIdentitySchema> {
  return PUBLICATION_PUBLIC_STORE_BY_ENVIRONMENT[environment];
}

export function privateStoreIdentityForEnvironment(
  environment: z.infer<typeof publicationEnvironmentSchema>,
): z.infer<typeof publicationPrivateStoreIdentitySchema> {
  return PUBLICATION_PRIVATE_STORE_BY_ENVIRONMENT[environment];
}

export function publicationStoreIdentityForEnvironment(
  environment: z.infer<typeof publicationEnvironmentSchema>,
  store: z.infer<typeof publicationStoreSchema>,
): z.infer<typeof publicationStoreIdentitySchema> {
  return store === 'public'
    ? publicStoreIdentityForEnvironment(environment)
    : privateStoreIdentityForEnvironment(environment);
}

export const publicationObjectOwnerSchemaV1 = z.strictObject({
  packageRecordId: z.uuidv7(),
  packageId: publicationPackageIdSchema,
  version: packageVersionSchema,
});
export type PublicationEnvironment = z.infer<typeof publicationEnvironmentSchema>;
export type PublicationPublicStoreIdentity = z.infer<
  typeof publicationPublicStoreIdentitySchema
>;
export type PublicationFailureV1 = z.infer<typeof publicationFailureDataSchemaV1>;
