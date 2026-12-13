import { WORKSHOP_RELEASE_DOCUMENT_PATHNAME_PATTERN } from '@daoyuan/content/workshop-identity/release-object-pathname';
import { z } from 'zod';

import {
  normalizedPrivateImageMetadataSchemaV1,
} from '@daoyuan/domain/assets';
import {
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
  refineNormalizedImageBlobId,
} from '@daoyuan/domain/normalized-image';
import { assetIdSchema, sha256Schema } from '@daoyuan/domain/mod-content/primitives';
import { DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE } from '@daoyuan/domain/dymod/media-types';

import {
  publicationArtifactObjectDescriptorSchema,
} from './object-ledger';
import { releasePublicationIdSchema } from './release-publication';
import {
  blobCleanupBatchIdSchema,
  blobCleanupItemIdSchema,
  publicationEnvironmentSchema,
  publicationDownloadUrlMatchesObjectUrl,
  publicationEtagSchema,
  publicationObjectDownloadUrlSchema,
  publicationObjectIdSchema,
  publicationObjectOwnerSchemaV1,
  publicationObjectPathnameSchema,
  publicationObjectUrlSchema,
  publicationPublicOriginSchema,
  publicationStoreIdentityForEnvironment,
  publicationStoreIdentitySchema,
  publicationStoreSchema,
  isReleaseAssetPathname,
  releaseArtifactPathname,
} from './shared';

export const REGISTRY_RELEASE_DOCUMENT_CONTENT_TYPE = 'application/json' as const;

const registryReleaseDocumentPathnameSchema = z.string().regex(
  WORKSHOP_RELEASE_DOCUMENT_PATHNAME_PATTERN,
  'Registry ReleaseDocument cleanup pathname must be canonical',
);

const blobCleanupObjectPathnameSchemaV1 = z.union([
  publicationObjectPathnameSchema,
  registryReleaseDocumentPathnameSchema,
]);

export function blobCleanupObjectUrlV1(origin: string, pathname: string): string {
  const parsedOrigin = publicationPublicOriginSchema.parse(origin);
  const parsedPathname = blobCleanupObjectPathnameSchemaV1.parse(pathname);
  return publicationObjectUrlSchema.parse(`${parsedOrigin}/${parsedPathname}`);
}

const imageMetadata = normalizedPrivateImageMetadataSchemaV1.shape;

/**
 * An image item keeps the storage identity and metadata columns its row
 * retains, not display metadata: deleting the object never needs a blur
 * placeholder, and an item that still carries one stays readable.
 */
const blobCleanupAssetObjectSchemaV1 = z.strictObject({
  kind: z.literal('asset'),
  assetId: assetIdSchema,
  normalizerVersion: imageMetadata.normalizerVersion,
  blobId: imageMetadata.blobId,
  sha256: imageMetadata.sha256,
  mimeType: imageMetadata.mimeType,
  width: imageMetadata.width,
  height: imageMetadata.height,
  byteLength: imageMetadata.byteLength,
  blurDataURL: imageMetadata.blurDataURL.optional(),
}).superRefine(refineNormalizedImageBlobId);

const registryReleaseDocumentCleanupObjectSchemaV1 = z.strictObject({
  kind: z.literal('registry_release_document'),
  sha256: sha256Schema,
  byteLength: z.number().int().positive().safe(),
  mediaType: z.literal(REGISTRY_RELEASE_DOCUMENT_CONTENT_TYPE),
});

const blobCleanupObjectDescriptorSchemaV1 = z.discriminatedUnion('kind', [
  blobCleanupAssetObjectSchemaV1,
  publicationArtifactObjectDescriptorSchema,
  registryReleaseDocumentCleanupObjectSchemaV1,
]);

const blobCleanupPublicObjectDestinationSchemaV1 = z.strictObject({
  store: z.literal('public'),
  url: publicationObjectUrlSchema,
  downloadUrl: publicationObjectDownloadUrlSchema,
  etag: publicationEtagSchema,
  contentType: z.enum([
    WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
    DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
    REGISTRY_RELEASE_DOCUMENT_CONTENT_TYPE,
  ]),
}).superRefine((destination, context) => {
  if (!publicationDownloadUrlMatchesObjectUrl(destination.url, destination.downloadUrl)) {
    context.addIssue({
      code: 'custom',
      path: ['downloadUrl'],
      message: 'Public cleanup URL pair must identify one immutable object',
    });
  }
});

const blobCleanupPrivateObjectDestinationSchemaV1 = z.strictObject({
  store: z.literal('private'),
  url: publicationObjectUrlSchema,
  etag: publicationEtagSchema,
  contentType: z.literal(DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE),
});

export const blobCleanupObjectDestinationSchemaV1 = z.discriminatedUnion('store', [
  blobCleanupPublicObjectDestinationSchemaV1,
  blobCleanupPrivateObjectDestinationSchemaV1,
]);

const blobCleanupItemIdentityShapeV1 = {
  cleanupItemId: blobCleanupItemIdSchema,
  cleanupBatchId: blobCleanupBatchIdSchema,
  sourceReleasePublicationId: releasePublicationIdSchema,
  sourceObjectId: publicationObjectIdSchema,
  // A source-local sort key survives changes to new publication limits.
  ordinal: z.number().int().nonnegative().safe(),
  buildPlanHash: sha256Schema.nullable(),
  objectInventoryHash: sha256Schema.nullable(),
  environment: publicationEnvironmentSchema,
  store: publicationStoreSchema,
  storeIdentity: publicationStoreIdentitySchema,
  publicOrigin: publicationPublicOriginSchema,
  owner: publicationObjectOwnerSchemaV1,
  pathname: blobCleanupObjectPathnameSchemaV1,
  object: blobCleanupObjectDescriptorSchemaV1,
  destination: blobCleanupObjectDestinationSchemaV1.nullable(),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
} as const;

export const blobCleanupItemDataSchemaV1 = z.discriminatedUnion('status', [
  z.object({
    ...blobCleanupItemIdentityShapeV1,
    status: z.literal('pending'),
    deletedAt: z.null(),
  }),
  z.object({
    ...blobCleanupItemIdentityShapeV1,
    status: z.literal('deleted'),
    deletedAt: z.iso.datetime({ offset: true }),
  }),
]).superRefine((item, context) => {
  const releaseDocument = item.object.kind === 'registry_release_document';
  const pathnameMatchesIdentity = item.object.kind === 'asset'
    ? isReleaseAssetPathname(
        item.pathname,
        item.owner.packageRecordId,
        item.owner.version,
        item.object.sha256,
      )
    : item.pathname === (item.object.kind === 'artifact'
      ? releaseArtifactPathname(item.owner.packageRecordId, item.owner.version)
      : `packages/${item.owner.packageRecordId}/releases/${item.owner.version}/release-document.json`);
  if (!pathnameMatchesIdentity) {
    context.addIssue({
      code: 'custom',
      path: ['pathname'],
      message: 'Cleanup item must preserve the exact object pathname',
    });
  }
  if (
    releaseDocument
      ? item.buildPlanHash !== null || item.objectInventoryHash !== null
      : item.buildPlanHash === null || item.objectInventoryHash === null
  ) {
    context.addIssue({
      code: 'custom',
      path: ['buildPlanHash'],
      message: 'Only publication objects carry publication build identities',
    });
  }
  if (
    (item.object.kind === 'artifact'
      ? item.store !== 'private'
      : item.store !== 'public')
    || item.storeIdentity !== publicationStoreIdentityForEnvironment(
      item.environment,
      item.store,
    )
  ) {
    context.addIssue({
      code: 'custom',
      path: ['store'],
      message: 'Cleanup Store must match its object kind and isolated environment',
    });
  }
  if (item.destination !== null) {
    const actualUrl = new URL(item.destination.url);
    const expectedContentType = item.object.kind === 'asset'
      ? WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE
      : item.object.kind === 'artifact'
        ? DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE
        : REGISTRY_RELEASE_DOCUMENT_CONTENT_TYPE;
    if (
      item.destination.store !== item.store
      || actualUrl.pathname !== `/${item.pathname}`
      || item.destination.contentType !== expectedContentType
      || (
        item.destination.store === 'public'
        && !publicationDownloadUrlMatchesObjectUrl(
          item.destination.url,
          item.destination.downloadUrl,
        )
      )
    ) {
      context.addIssue({
        code: 'custom',
        path: ['destination'],
        message: 'Cleanup must preserve one complete immutable object identity',
      });
    }
  }
  const createdAt = Date.parse(item.createdAt);
  const updatedAt = Date.parse(item.updatedAt);
  const deletedAt = item.deletedAt === null ? null : Date.parse(item.deletedAt);
  if (
    updatedAt < createdAt
    || (deletedAt !== null && deletedAt < createdAt)
    || updatedAt < (deletedAt ?? createdAt)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['updatedAt'],
      message: 'Cleanup item lifecycle timestamps must be monotonic',
    });
  }
});

export type BlobCleanupItemDataV1 = z.infer<typeof blobCleanupItemDataSchemaV1>;
export type BlobCleanupObjectDestinationV1 = z.infer<
  typeof blobCleanupObjectDestinationSchemaV1
>;
